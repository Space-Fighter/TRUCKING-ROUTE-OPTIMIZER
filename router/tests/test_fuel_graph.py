from router.services import fuel_graph


def _candidate(distance, price, name="s"):
    return {"distance_into_trip_miles": distance, "price_per_gallon": price, "name": name}


def test_short_trip_needs_no_stops():
    plan = fuel_graph.solve(candidates=[], total_distance_miles=300, starting_range_miles=500)
    assert plan["feasible"] is True
    assert plan["stops"] == []
    assert plan["total_fuel_cost"] == 0.0


def test_picks_cheaper_station_over_nearer_pricier_one():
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


def test_single_stop_priced_on_full_leg_from_start_not_next_hop():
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


def test_infeasible_gap_is_reported():
    # 1200mi trip, range 500, only one station at mile 100 -- nothing else is
    # within range of it, so the gap runs all the way to the finish line.
    candidates = [_candidate(100, price=3.00, name="only-one")]
    plan = fuel_graph.solve(candidates, total_distance_miles=1200, starting_range_miles=500)
    assert plan["feasible"] is False
    assert plan["stops"] == []
    assert "100.0" in plan["infeasible_reason"]
    assert "1200.0" in plan["infeasible_reason"]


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
