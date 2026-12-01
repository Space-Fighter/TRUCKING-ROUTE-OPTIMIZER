"""Corridor filter + projection: which stations sit near the route, and how
far into the trip they are.

Method (locked in during the spec interview): treat the OSRM route as one
polyline. Keep stations within CORRIDOR_WIDTH_MILES of that line (straight-line
distance, not road distance). For each kept station, project it onto the
nearest point on the line and use that point's cumulative distance-along-route
as the station's `distance_into_trip_miles`.

Perf: a full-resolution OSRM "full overview" polyline can have thousands of
points; checking ~7,500 stations against every segment of it would be slow in
pure Python. So: (1) the polyline used for the segment-distance math is
downsampled (keeping cumulative distance accuracy from the full-resolution
geometry at each kept vertex) — 8mi corridor tolerance comfortably absorbs the
resulting sub-mile precision loss; and (2) a grid index means each station is
only measured against the few segments near it, instead of all of them.

The grid gives exactly the same answer as checking every segment. A segment's
distance is measured in a flat frame scaled at that segment's own mid-latitude,
so a point within `width` miles of it must lie inside the segment's lat/lon box
grown by width / MILES_PER_DEGREE in latitude and width / (MILES_PER_DEGREE *
cos(mid_lat)) in longitude. Each segment is registered in every grid cell that
grown box touches, so a station's cell lists every segment within `width` of it
— including its nearest one whenever it is a candidate at all.
"""
import math

EARTH_RADIUS_MILES = 3958.8
MILES_PER_DEGREE = math.radians(1.0) * EARTH_RADIUS_MILES
MAX_POLYLINE_POINTS_FOR_PROJECTION = 400
GRID_CELL_DEGREES = 0.25
# Grows each segment's box by 1% more than the exact bound, so float rounding
# at the boundary can't drop a segment; extra segments only cost a check.
GRID_PAD_SLACK = 1.01


def haversine_miles(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlambda / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(a)))


def _cumulative_distances(coordinates):
    """coordinates: [[lon, lat], ...]. Returns list of cumulative miles, same length."""
    cum = [0.0]
    for (lon1, lat1), (lon2, lat2) in zip(coordinates, coordinates[1:]):
        cum.append(cum[-1] + haversine_miles(lat1, lon1, lat2, lon2))
    return cum


def _downsample(coordinates, cumulative, max_points):
    n = len(coordinates)
    if n <= max_points:
        return coordinates, cumulative
    step = (n - 1) / (max_points - 1)
    idx = sorted({round(i * step) for i in range(max_points)} | {0, n - 1})
    return [coordinates[i] for i in idx], [cumulative[i] for i in idx]


def _point_to_segment(px, py, ax, ay, bx, by):
    """All args in local flat (miles) coordinates. Returns (distance, t) where
    t in [0, 1] is how far along A->B the closest point is."""
    abx, aby = bx - ax, by - ay
    seg_len_sq = abx * abx + aby * aby
    if seg_len_sq == 0:
        return math.hypot(px - ax, py - ay), 0.0
    t = ((px - ax) * abx + (py - ay) * aby) / seg_len_sq
    t = max(0.0, min(1.0, t))
    cx, cy = ax + t * abx, ay + t * aby
    return math.hypot(px - cx, py - cy), t


def _to_local_xy(lat, lon, ref_lat, ref_lon):
    x = math.radians(lon - ref_lon) * math.cos(math.radians(ref_lat)) * EARTH_RADIUS_MILES
    y = math.radians(lat - ref_lat) * EARTH_RADIUS_MILES
    return x, y


def project_onto_route(route_coordinates, cumulative_distances, lat, lon):
    """Returns (min_distance_miles, distance_into_trip_miles) for one point
    against the (possibly downsampled) route polyline."""
    best_dist = math.inf
    best_along = 0.0
    for i in range(len(route_coordinates) - 1):
        alon, alat = route_coordinates[i]
        blon, blat = route_coordinates[i + 1]
        ref_lat = (alat + blat) / 2
        ref_lon = (alon + blon) / 2
        ax, ay = _to_local_xy(alat, alon, ref_lat, ref_lon)
        bx, by = _to_local_xy(blat, blon, ref_lat, ref_lon)
        px, py = _to_local_xy(lat, lon, ref_lat, ref_lon)
        dist, t = _point_to_segment(px, py, ax, ay, bx, by)
        if dist < best_dist:
            best_dist = dist
            best_along = cumulative_distances[i] + t * (cumulative_distances[i + 1] - cumulative_distances[i])
    return best_dist, best_along


def _grid_cell(lat, lon):
    return math.floor(lat / GRID_CELL_DEGREES), math.floor(lon / GRID_CELL_DEGREES)


def _build_segment_grid(route_coordinates, width_miles):
    """Returns (segments, grid). segments[i] = (ref_lat, ref_lon, ax, ay, bx, by)
    for segment i in its own local frame (same frame as project_onto_route).
    grid maps a cell to the ascending list of segment indices whose box, grown
    by width_miles, touches that cell."""
    segments = []
    grid = {}
    lat_pad = width_miles / MILES_PER_DEGREE * GRID_PAD_SLACK
    for i in range(len(route_coordinates) - 1):
        alon, alat = route_coordinates[i]
        blon, blat = route_coordinates[i + 1]
        ref_lat = (alat + blat) / 2
        ref_lon = (alon + blon) / 2
        ax, ay = _to_local_xy(alat, alon, ref_lat, ref_lon)
        bx, by = _to_local_xy(blat, blon, ref_lat, ref_lon)
        segments.append((ref_lat, ref_lon, ax, ay, bx, by))

        lon_pad = width_miles / (MILES_PER_DEGREE * max(math.cos(math.radians(ref_lat)), 1e-6)) * GRID_PAD_SLACK
        row_lo, col_lo = _grid_cell(min(alat, blat) - lat_pad, min(alon, blon) - lon_pad)
        row_hi, col_hi = _grid_cell(max(alat, blat) + lat_pad, max(alon, blon) + lon_pad)
        for row in range(row_lo, row_hi + 1):
            for col in range(col_lo, col_hi + 1):
                grid.setdefault((row, col), []).append(i)
    return segments, grid


def _project_near(segments, segment_ids, cumulative_distances, lat, lon):
    """project_onto_route restricted to segment_ids (ascending), with identical
    arithmetic and tie-breaking."""
    best_dist = math.inf
    best_along = 0.0
    for i in segment_ids:
        ref_lat, ref_lon, ax, ay, bx, by = segments[i]
        px, py = _to_local_xy(lat, lon, ref_lat, ref_lon)
        dist, t = _point_to_segment(px, py, ax, ay, bx, by)
        if dist < best_dist:
            best_dist = dist
            best_along = cumulative_distances[i] + t * (cumulative_distances[i + 1] - cumulative_distances[i])
    return best_dist, best_along


def filter_candidates(route_coordinates, stations, corridor_width_miles):
    """route_coordinates: [[lon, lat], ...] from OSRM (full resolution).
    stations: list of dicts with 'lat', 'lon' (plus arbitrary other fields).
    Returns a new list of station dicts (copies) with 'distance_into_trip_miles'
    added, for every station within corridor_width_miles of the route.
    """
    full_cumulative = _cumulative_distances(route_coordinates)
    proj_coordinates, proj_cumulative = _downsample(
        route_coordinates, full_cumulative, MAX_POLYLINE_POINTS_FOR_PROJECTION
    )
    segments, grid = _build_segment_grid(proj_coordinates, corridor_width_miles)

    # Many stations share a city-centre coordinate; project each point once.
    projected = {}
    candidates = []
    for station in stations:
        lat, lon = station["lat"], station["lon"]
        key = (lat, lon)
        if key not in projected:
            segment_ids = grid.get(_grid_cell(lat, lon))
            projected[key] = (
                _project_near(segments, segment_ids, proj_cumulative, lat, lon) if segment_ids else None
            )
        if projected[key] is None:
            continue
        dist, along = projected[key]
        if dist <= corridor_width_miles:
            candidate = dict(station)
            candidate["distance_into_trip_miles"] = along
            candidate["distance_from_route_miles"] = dist
            candidates.append(candidate)

    candidates.sort(key=lambda c: c["distance_into_trip_miles"])
    return candidates
