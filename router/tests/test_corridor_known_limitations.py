"""Characterization tests for known, accepted limitations of the straight-line
corridor model (see .plans/fuel-router-spec.md: corridor filtering uses
perpendicular distance to the route polyline, not real road-network distance,
to stay within the "one routing call" budget). These scenarios don't fail --
they document, on purpose, what the model cannot see: which side of a divided
highway a point is on, whether two close passes of a winding route are really
the same opportunity, and whether a nearby station is actually reachable
without a long real-world loop. If a future change to corridor.py alters this
behavior, these tests should force a deliberate decision about it rather than
let it drift silently.
"""
from router.services import corridor


def test_opposite_side_of_divided_highway_is_accepted_at_face_value():
    # A gas station directly across a divided highway from the route sits a
    # fraction of a mile away in a straight line -- but in reality you can't
    # cross the median; reaching it means continuing to the next interchange,
    # crossing over, and coming back, which can easily cost several real
    # miles. corridor.py has no notion of "which side of the road" a point is
    # on, only perpendicular distance, so it reports the fictionally-short
    # distance as this station's detour. This is accepted (see spec: avoiding
    # a routing-API call per candidate station), not a bug.
    route = [[-90.0, 40.0], [-89.0, 40.0]]
    station = {"name": "across-the-median", "lat": 40.005, "lon": -89.5}

    result = corridor.filter_candidates(route, [station], corridor_width_miles=8.0)

    assert len(result) == 1
    # ~0.35mi (0.005 degrees of latitude) -- not the several real miles a
    # U-turn at the next interchange would actually cost.
    assert 0.2 < result[0]["distance_from_route_miles"] < 0.5


def test_route_passing_near_the_same_spot_twice_binds_to_the_nearer_pass():
    # A route that goes east, loops north, then comes back west passes near
    # the same longitude twice: once early (heading east, y=40.000) and once
    # late (heading west, y=40.100, directly above the first pass). A station
    # sitting between the two is closer to the LATE pass (2.76mi) than the
    # EARLY one (4.14mi), even though the early pass is also well within
    # range (8mi corridor). filter_candidates picks the single nearest
    # segment overall, so this station is bound to the late position -- the
    # system doesn't recognize that the vehicle was also plausibly within
    # reach of it much earlier, just a bit farther away. On a route that
    # doubles back, "nearest pass" and "first pass" are not the same thing,
    # and only the nearest one is ever considered.
    route = [
        [-90.0, 40.000],  # P0: start
        [-89.0, 40.000],  # P1: ~52.9mi east (early pass through this longitude band)
        [-89.0, 40.100],  # P2: ~6.9mi north (connector)
        [-90.0, 40.100],  # P3: ~52.9mi back west (late pass, directly above the early one)
        [-90.5, 40.100],  # P4: continues further west
    ]
    station = {"name": "between-the-two-passes", "lat": 40.060, "lon": -89.5}

    result = corridor.filter_candidates(route, [station], corridor_width_miles=8.0)

    assert len(result) == 1
    stop = result[0]
    # Nearest pass (late, ~2.76mi off) wins over the early one (~4.14mi off).
    assert 2.0 < stop["distance_from_route_miles"] < 3.5
    # Bound to the LATE pass's position (~86mi in), not the early one (~26mi in,
    # which is where a human glancing at the map might expect it).
    assert stop["distance_into_trip_miles"] > 70.0


def test_long_real_world_detour_is_indistinguishable_from_an_easy_one():
    # Two stations sit at the identical straight-line distance from the route
    # (3mi). One is genuinely an easy pull-off; the other is across a river
    # with the nearest bridge 15 miles out of the way -- a real ~30mi round
    # trip. corridor.py and fuel_graph's cost model only ever see
    # distance_from_route_miles, so both are treated as an equally cheap 3mi
    # detour. The system has no signal to tell these apart, by design (doing
    # so would need a routing-API call per candidate station, which the
    # "minimize external calls" requirement rules out) -- confirmed here by
    # showing their computed detours are identical regardless of label.
    route = [[-90.0, 40.0], [-89.0, 40.0]]
    stations = [
        {"name": "easy-pull-off", "lat": 40.0 + 3.0 / 69.0, "lon": -89.6},
        {"name": "far-side-of-the-river", "lat": 40.0 + 3.0 / 69.0, "lon": -89.4},
    ]

    result = corridor.filter_candidates(route, stations, corridor_width_miles=8.0)

    by_name = {c["name"]: c["distance_from_route_miles"] for c in result}
    assert set(by_name) == {"easy-pull-off", "far-side-of-the-river"}
    assert abs(by_name["easy-pull-off"] - by_name["far-side-of-the-river"]) < 0.01
