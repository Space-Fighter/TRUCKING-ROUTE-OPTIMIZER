from router.services import corridor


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
