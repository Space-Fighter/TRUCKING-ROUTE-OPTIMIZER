from router.services import baseline_graph


def _candidate(distance, price, name="s", offset=0.0):
    return {
        "distance_into_trip_miles": distance,
        "price_per_gallon": price,
        "name": name,
        "distance_from_route_miles": offset,
    }


def test_short_trip_needs_no_stops():
    plan = baseline_graph.solve(candidates=[], total_distance_miles=300, starting_range_miles=500)
    assert plan["feasible"] is True
    assert plan["stops"] == []
    assert plan["total_fuel_cost"] == 0.0
    assert plan["num_stops"] == 0


def test_first_stop_pays_missing_starting_fuel(settings):
    settings.FUEL_RESERVE_MILES = 0
    # Trigger threshold is unchanged; the 20mi stop is reachable on 100mi of
    # starting range, and the 400mi stop bridges the remaining trip.
    candidates = [
        _candidate(20, price=4.00, name="first"),
        _candidate(400, price=4.00, name="second"),
    ]
    partial = baseline_graph.solve(candidates, 900, 100)
    full = baseline_graph.solve([_candidate(400, 4.00, "first")], 900, 500)
    assert partial["feasible"] and full["feasible"]
    assert partial["total_fuel_cost"] == 320.0
    assert full["total_fuel_cost"] == 160.0


def test_partial_start_can_finish_without_stops():
    plan = baseline_graph.solve([], 300, 350)
    assert plan["feasible"] and plan["stops"] == []
    assert plan["total_fuel_cost"] == 0


def test_baseline_partial_fuel_trigger_and_negative_trigger(settings):
    settings.FUEL_RESERVE_MILES = 0
    later = baseline_graph.solve([
        _candidate(50, 4.0, "before-trigger"),
        _candidate(80, 4.0, "after-trigger"),
        _candidate(480, 4.0, "bridge"),
    ], 600, 200)
    immediate = baseline_graph.solve([
        _candidate(20, 4.0, "nearest"), _candidate(90, 4.0, "later"),
        _candidate(490, 4.0, "bridge"),
    ], 900, 100)
    assert later["feasible"] and later["stops"][0]["name"] == "after-trigger"
    assert immediate["feasible"] and immediate["stops"][0]["name"] == "nearest"


def test_reports_when_starting_fuel_cannot_reach_a_station():
    plan = baseline_graph.solve([_candidate(10, 3.0, offset=8.4)], 900, 15)

    assert plan["feasible"] is False
    assert plan["infeasible_reason"] == (
        "starting fuel (15.0 mi) can't reach any station; nearest is 18.4 mi away incl. detour"
    )


def test_low_carryover_can_reach_a_nearby_station():
    candidates = [
        _candidate(0.6, 4.0, "near-start"),
        _candidate(490, 4.0, "bridge"),
    ]
    plan = baseline_graph.solve(candidates, 900, 9.85)
    assert plan["feasible"]
    assert plan["stops"][0]["name"] == "near-start"


def test_low_start_fuel_reports_a_station_beyond_starting_range():
    plan = baseline_graph.solve([_candidate(0, 4.0, offset=6.0)], 900, 4.37)
    assert not plan["feasible"]
    assert "starting fuel (4.4 mi) can't reach any station" in plan["infeasible_reason"]
    assert "nearest is 6.0 mi away" in plan["infeasible_reason"]


def test_baseline_picks_station_projected_at_leg_start():
    plan = baseline_graph.solve([_candidate(0.0, 4.0, "current-city")], 100, 38.3)
    assert plan["feasible"]
    assert [s["name"] for s in plan["stops"]] == ["current-city"]


def test_reserve_reduces_reachable_hops_without_changing_trigger(settings):
    settings.FUEL_RESERVE_MILES = 10
    assert baseline_graph.solve([_candidate(495, 3.0)], 950, 500)["feasible"] is False
    assert baseline_graph.solve([_candidate(490, 3.0)], 950, 500)["feasible"] is True


def test_ignores_reachable_station_before_the_25pct_trigger(settings):
    settings.FUEL_RESERVE_MILES = 0
    # Full 500mi tank -> trigger at 500 - 125 = 375mi. A station at 100mi is
    # reachable but the driver isn't looking for gas yet; one at 400mi is past
    # the trigger and should be taken instead.
    candidates = [
        _candidate(100, price=2.00, name="too-early"),
        _candidate(400, price=2.00, name="past-trigger"),
    ]
    plan = baseline_graph.solve(candidates, total_distance_miles=900, starting_range_miles=500)
    assert plan["feasible"] is True
    assert [s["name"] for s in plan["stops"]] == ["past-trigger"]


def test_picks_nearest_hop_regardless_of_price(settings):
    settings.FUEL_RESERVE_MILES = 0
    # Both candidates are past the trigger (375mi). "near" has a much higher
    # price but a smaller detour-inclusive hop (400mi vs 408mi) -- the
    # baseline must pick it anyway, proving the decision is purely distance,
    # never price.
    candidates = [
        _candidate(400, price=5.00, name="near-higher-price", offset=0.0),
        _candidate(398, price=1.00, name="far-offset-cheap", offset=10.0),
    ]
    plan = baseline_graph.solve(candidates, total_distance_miles=900, starting_range_miles=500)
    assert plan["feasible"] is True
    assert [s["name"] for s in plan["stops"]] == ["near-higher-price"]


def test_multi_stop_trip():
    # 1300mi trip, full tank. Needs at least two stops; each one should land
    # past its own leg's trigger point and reset the range to full.
    candidates = [
        _candidate(400, price=3.00, name="first"),
        _candidate(850, price=3.00, name="second"),
    ]
    plan = baseline_graph.solve(candidates, total_distance_miles=1300, starting_range_miles=500)
    assert plan["feasible"] is True
    assert [s["name"] for s in plan["stops"]] == ["first", "second"]
    assert plan["num_stops"] == 2


def test_infeasible_when_nothing_reachable_past_the_trigger():
    # After the first stop (at 400mi, tank back to full 500), the only other
    # candidate (420mi) is reachable but sits well before the next trigger
    # point (400 + 375 = 775mi) -- a real driver wouldn't have stopped there
    # yet, and nothing else exists before the tank runs out at mile 900.
    candidates = [
        _candidate(400, price=3.00, name="first"),
        _candidate(420, price=3.00, name="too-early-for-leg-two"),
    ]
    plan = baseline_graph.solve(candidates, total_distance_miles=1500, starting_range_miles=500)
    assert plan["feasible"] is False
    assert plan["stops"] == []
    assert "400.0" in plan["infeasible_reason"]
    assert "before the 375.0mi trigger" in plan["infeasible_reason"]


def test_metrics_weighted_average_and_detour_total():
    candidates = [
        _candidate(400, price=2.00, name="a", offset=5.0),
        _candidate(850, price=4.00, name="b", offset=1.0),
    ]
    plan = baseline_graph.solve(candidates, total_distance_miles=1200, starting_range_miles=500)
    assert plan["feasible"] is True
    assert plan["num_stops"] == 2
    gallons_a = (400 + 5.0) / 10
    gallons_b = ((850 - 400) + 1.0) / 10
    expected_avg = (gallons_a * 2.00 + gallons_b * 4.00) / (gallons_a + gallons_b)
    assert abs(plan["avg_price_per_gallon"] - expected_avg) < 1e-6
    assert abs(plan["total_detour_miles"] - 6.0) < 1e-6
