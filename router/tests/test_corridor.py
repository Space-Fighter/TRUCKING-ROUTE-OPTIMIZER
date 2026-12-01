import math
import random

from router.services import corridor


def _brute_force(route, stations, width):
    """Every station against every segment, no grid: the reference answer."""
    full = corridor._cumulative_distances(route)
    coords, cumulative = corridor._downsample(route, full, corridor.MAX_POLYLINE_POINTS_FOR_PROJECTION)
    kept = []
    for s in stations:
        dist, along = corridor.project_onto_route(coords, cumulative, s["lat"], s["lon"])
        if dist <= width:
            kept.append((s["name"], along, dist))
    return sorted(kept, key=lambda k: k[1])


def test_haversine_known_distance():
    # Chicago to St. Louis is roughly 260 miles as the crow flies.
    d = corridor.haversine_miles(41.8781, -87.6298, 38.6270, -90.1994)
    assert 250 < d < 270


def test_filter_candidates_keeps_on_route_station_and_drops_far_one():
    route = [[-90.0, 40.0], [-89.0, 40.0], [-88.0, 40.0]]  # straight line, 40N
    stations = [
        {"name": "on-route", "lat": 40.01, "lon": -89.0},   # ~0.7mi off
        {"name": "far-away", "lat": 45.0, "lon": -89.0},    # hundreds of miles off
    ]
    result = corridor.filter_candidates(route, stations, corridor_width_miles=8.0)
    names = [c["name"] for c in result]
    assert "on-route" in names
    assert "far-away" not in names


def test_distance_into_trip_increases_along_route():
    route = [[-90.0, 40.0], [-89.0, 40.0], [-88.0, 40.0]]
    stations = [
        {"name": "early", "lat": 40.0, "lon": -89.8},
        {"name": "late", "lat": 40.0, "lon": -88.2},
    ]
    result = corridor.filter_candidates(route, stations, corridor_width_miles=8.0)
    by_name = {c["name"]: c["distance_into_trip_miles"] for c in result}
    assert by_name["early"] < by_name["late"]


def test_grid_index_matches_brute_force_exactly():
    # Winding routes at different latitudes, with points placed just inside,
    # exactly at, and just outside the corridor edge: the grid must keep the
    # same stations with bit-identical distances as checking every segment.
    rng = random.Random(42)
    for _ in range(40):
        lat, lon = rng.uniform(25, 49), rng.uniform(-124, -68)
        route = [[lon, lat]]
        for _ in range(rng.randint(2, 600)):
            angle = rng.uniform(0, 2 * math.pi)
            step = rng.choice([0.01, 0.05, 0.3])
            lon, lat = route[-1]
            route.append([lon + step * math.cos(angle), min(49.5, max(24.0, lat + step * math.sin(angle)))])
        width = rng.choice([1.0, 8.0, 20.0])
        stations = []
        for i in range(200):
            plon, plat = route[rng.randrange(len(route))]
            offset = width * rng.choice([0.5, 0.99, 1.0, 1.01, 2.0]) / corridor.MILES_PER_DEGREE
            angle = rng.uniform(0, 2 * math.pi)
            stations.append({
                "name": f"s{i}",
                "lat": plat + offset * math.sin(angle),
                "lon": plon + offset * math.cos(angle) / math.cos(math.radians(plat)),
            })
        grid = [(c["name"], c["distance_into_trip_miles"], c["distance_from_route_miles"])
                for c in corridor.filter_candidates(route, stations, width)]
        assert grid == _brute_force(route, stations, width)


def test_stations_sharing_a_coordinate_get_identical_results():
    route = [[-90.0, 40.0], [-89.0, 40.0]]
    stations = [{"name": "a", "lat": 40.02, "lon": -89.5}, {"name": "b", "lat": 40.02, "lon": -89.5}]
    a, b = corridor.filter_candidates(route, stations, corridor_width_miles=8.0)
    assert (a["distance_into_trip_miles"], a["distance_from_route_miles"]) == (
        b["distance_into_trip_miles"], b["distance_from_route_miles"])
