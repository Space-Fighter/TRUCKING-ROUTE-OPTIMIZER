from router.services import fuel_graph


def _candidate(distance, price, name="s", offset=0.0):
    return {
        "distance_into_trip_miles": distance,
        "price_per_gallon": price,
        "name": name,
        "distance_from_route_miles": offset,
    }


def test_short_trip_needs_no_stops():
    plan = fuel_graph.solve(candidates=[], total_distance_miles=300, starting_range_miles=500)
    assert plan["feasible"] is True
    assert plan["stops"] == []
    assert plan["total_fuel_cost"] == 0.0
    assert plan["num_stops"] == 0
    assert plan["avg_price_per_gallon"] == 0.0
    assert plan["total_detour_miles"] == 0.0


def test_trip_shorter_than_partial_starting_fuel_needs_no_stops():
    plan = fuel_graph.solve([], 300, 350)
    assert plan["feasible"] and plan["stops"] == []
    assert plan["total_fuel_cost"] == 0


def test_trip_equal_to_starting_fuel_needs_no_stops(settings):
    settings.FUEL_RESERVE_MILES = 0
    plan = fuel_graph.solve([], 300, 300)
    assert plan["feasible"] and plan["stops"] == []


def test_part_full_start_pays_missing_fuel_at_first_stop(settings):
    settings.FUEL_RESERVE_MILES = 0
    # Starting with only 100mi means the first stop must be reachable; the
    # solver can then choose the intermediate station to reach the finish.
    candidates = [
        _candidate(20, price=4.00, name="first"),
        _candidate(400, price=4.00, name="second"),
    ]
    partial = fuel_graph.solve(candidates, 900, 100)
    full = fuel_graph.solve([_candidate(400, price=4.00, name="first")], 900, 500)
    assert partial["feasible"] and full["feasible"]
    assert partial["stops"][0]["gallons_purchased"] == 42.0
    assert partial["total_fuel_cost"] == 320.0
    assert full["total_fuel_cost"] == 160.0


def test_reports_when_starting_fuel_cannot_reach_a_station():
    plan = fuel_graph.solve([_candidate(10, 3.0, offset=8.4)], 900, 15)

    assert plan["feasible"] is False
    assert plan["infeasible_reason"] == (
        "starting fuel (15.0 mi) can't reach any station; nearest is 18.4 mi away incl. detour"
    )


def test_starting_fuel_detour_counts_toward_reachability(settings):
    settings.FUEL_RESERVE_MILES = 0
    unreachable = fuel_graph.solve([_candidate(40, 4.0, offset=6)], 100, 45)
    reachable = fuel_graph.solve([_candidate(40, 4.0, offset=5)], 100, 45)
    assert not unreachable["feasible"]
    assert reachable["feasible"]


def test_minimum_starting_fuel_returns_clear_infeasible_result():
    plan = fuel_graph.solve([_candidate(20, 4.0)], 900, 1)
    assert not plan["feasible"]
    assert "starting fuel (1.0 mi) can't reach any station" in plan["infeasible_reason"]


def test_low_carryover_can_reach_nearby_station_with_bounded_reserve():
    candidates = [
        _candidate(0.6, 4.0, "near-start"),
        _candidate(490, 4.0, "bridge"),
    ]
    plan = fuel_graph.solve(candidates, 900, 9.85)
    assert plan["feasible"]
    assert plan["stops"][0]["name"] == "near-start"


def test_low_start_fuel_reports_nearest_station_gap_to_one_decimal():
    plan = fuel_graph.solve([_candidate(0, 4.0, offset=6.0)], 900, 4.37)
    assert not plan["feasible"]
    assert "starting fuel (4.4 mi) can't reach any station" in plan["infeasible_reason"]
    assert "nearest is 6.0 mi away" in plan["infeasible_reason"]


def test_optimal_solver_accounts_for_top_up_when_selecting_first_station(settings):
    settings.FUEL_RESERVE_MILES = 0
    candidates = [
        _candidate(10, 3.00, "A"), _candidate(90, 3.50, "B"),
        _candidate(490, 3.00, "bridge"),
    ]
    plan = fuel_graph.solve(candidates, 900, 100)
    assert plan["feasible"]
    assert [s["name"] for s in plan["stops"]][0] == "A"
    assert plan["stops"][0]["gallons_purchased"] == 41
    assert plan["stops"][0]["cost"] == 123


def test_reserve_reduces_reachable_hops(settings):
    candidates = [_candidate(495, 3.0)]
    settings.FUEL_RESERVE_MILES = 10
    assert fuel_graph.solve(candidates, 950, 500)["feasible"] is False

    candidates = [_candidate(490, 3.0)]
    assert fuel_graph.solve(candidates, 950, 500)["feasible"] is True


def test_picks_cheaper_station_over_nearer_pricier_one(settings):
    settings.FUEL_RESERVE_MILES = 0
    # 950mi trip, range 500. Two reachable stations around the 500mi cliff:
    # a nearby expensive one (480mi) and a cheaper one a bit further but still
    # reachable (495mi) with enough range left to finish (950-495=455<=500).
    # Dijkstra should prefer the cheaper one.
    candidates = [
        _candidate(480, price=4.00, name="pricier-but-closer"),
        _candidate(495, price=2.50, name="cheaper-but-further"),
    ]
    plan = fuel_graph.solve(candidates, total_distance_miles=950, starting_range_miles=500)
    assert plan["feasible"] is True
    assert [s["name"] for s in plan["stops"]] == ["cheaper-but-further"]
    # "Always top off to full": the gallons bought at a stop equal however far
    # you drove to reach it (495mi from start), priced at that stop ($2.50/gal).
    assert abs(plan["total_fuel_cost"] - (495 / 10 * 2.50)) < 1e-6
    assert plan["num_stops"] == 1
    assert abs(plan["avg_price_per_gallon"] - 2.50) < 1e-6
    assert plan["total_detour_miles"] == 0.0


def test_single_stop_priced_on_full_leg_from_start_not_next_hop(settings):
    settings.FUEL_RESERVE_MILES = 0
    # Regression test: the gallons bought at a stop must reflect the distance
    # driven to REACH it (here, 400mi from start), not the distance to
    # whatever station comes after it. A stop 50mi further down the road must
    # not make this one look like it only bought 50mi worth of fuel.
    candidates = [
        _candidate(400, price=2.00, name="first"),
        _candidate(450, price=2.00, name="second"),
    ]
    plan = fuel_graph.solve(candidates, total_distance_miles=900, starting_range_miles=500)
    assert plan["feasible"] is True
    first_stop = next(s for s in plan["stops"] if s["name"] == "first")
    assert abs(first_stop["gallons_purchased"] - 40.0) < 1e-6  # 400mi / 10mpg
    assert abs(first_stop["cost"] - 80.0) < 1e-6  # 40gal * $2.00
    assert plan["num_stops"] == 1  # cheapest path only needs this one stop


def test_detour_offset_counts_against_range_and_cost():
    # Two stations project to nearly the same point on the route (490 vs 495mi
    # in), but "far-offset" sits 20mi off the corridor while "near-offset" sits
    # right on it. far-offset's lower price is a trap: its detour (495+20=515mi)
    # exceeds the 500mi starting range, so it's actually unreachable as a first
    # stop at all -- the algorithm must fall back to near-offset despite its
    # higher per-gallon price.
    candidates = [
        _candidate(495, price=2.00, name="far-offset-cheaper-price", offset=20.0),
        _candidate(490, price=2.10, name="near-offset-pricier", offset=0.0),
    ]
    plan = fuel_graph.solve(candidates, total_distance_miles=900, starting_range_miles=500)
    assert plan["feasible"] is True
    assert [s["name"] for s in plan["stops"]] == ["near-offset-pricier"]
    assert abs(plan["total_fuel_cost"] - (490 / 10 * 2.10)) < 1e-6
    assert plan["num_stops"] == 1
    assert plan["total_detour_miles"] == 0.0  # the chosen station has offset 0


def test_infeasible_gap_is_reported():
    # 1200mi trip, range 500, only one station at mile 100 -- nothing else is
    # within range of it, so the gap runs all the way to the finish line.
    candidates = [_candidate(100, price=3.00, name="only-one")]
    plan = fuel_graph.solve(candidates, total_distance_miles=1200, starting_range_miles=500)
    assert plan["feasible"] is False
    assert plan["stops"] == []
    assert "100.0" in plan["infeasible_reason"]
    assert "1200.0" in plan["infeasible_reason"]
    assert plan["num_stops"] == 0
    assert plan["avg_price_per_gallon"] == 0.0


def test_multi_stop_cheapest_path():
    # 1100mi trip, range 500. Must stop at least twice. Verify it picks a
    # 2-stop combo cheaper than the greedy "always nearest reachable" pick.
    candidates = [
        _candidate(490, price=4.00, name="A-near-expensive"),
        _candidate(400, price=2.00, name="B-cheap-earlier"),
        _candidate(850, price=2.00, name="C-cheap-later"),
    ]
    plan = fuel_graph.solve(candidates, total_distance_miles=1100, starting_range_miles=500)
    assert plan["feasible"] is True
    names = [s["name"] for s in plan["stops"]]
    assert names == ["B-cheap-earlier", "C-cheap-later"]
    # start->B (400mi @ $2) + B->C (450mi @ $2) = 80 + 90 = 170, cheaper than
    # any path that stops at the $4 station instead.
    assert abs(plan["total_fuel_cost"] - 170.0) < 1e-6
    assert plan["num_stops"] == 2
    assert abs(plan["avg_price_per_gallon"] - 2.00) < 1e-6
    assert plan["total_detour_miles"] == 0.0
