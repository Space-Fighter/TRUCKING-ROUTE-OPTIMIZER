from unittest.mock import Mock, patch

from router import views


@patch("router.views.geocoding.geocode", side_effect=[(41.0, -87.0), (39.0, -104.0)])
@patch("router.views.routing.get_route", return_value={
    "coordinates": [[-87.0, 41.0], [-104.0, 39.0]],
    "distance_miles": 495.0,
    "leg_miles": [495.0],
})
@patch("router.views.corridor.filter_candidates", return_value=[])
def test_495_mile_full_tank_route_runs_solver_and_failed_plan_has_no_warning(
    _corridor, _route, _geocode, settings
):
    settings.FUEL_RESERVE_MILES = 10
    solver = Mock(return_value={
        "feasible": False,
        "stops": [],
        "total_fuel_cost": 0.0,
        "infeasible_reason": "no reachable station",
        "num_stops": 0,
        "avg_price_per_gallon": 0.0,
        "total_detour_miles": 0.0,
    })

    response = views._run_pipeline(
        {"start": "Chicago, IL", "finish": "Denver, CO", "starting_range_miles": 500.0},
        solver,
    )

    assert solver.called
    assert response.data["fuel_warning"] is None
    assert set(response.data) == {
        "distance_miles", "route", "fuel_stops", "total_fuel_cost",
        "fuel_left_at_finish_miles", "finish_top_up_gallons", "finish_top_up_cost", "total_cost_with_top_up",
        "estimated_total_fuel_cost", "feasible", "infeasible_reason", "fuel_warning",
        "num_stops", "avg_price_per_gallon", "total_detour_miles", "elapsed_ms",
        "osrm_call_count",
    }


def test_one_way_top_up_metrics_for_stops_no_stops_partial_start_and_infeasible(settings):
    settings.DEFAULT_RANGE_MILES = 500
    settings.MILES_PER_GALLON = 10
    settings.FUEL_RESERVE_MILES = 10

    def run(distance, starting_range, feasible, stops=None, legs=None):
        with patch("router.views.geocoding.geocode", side_effect=[(40.0, -90.0), (41.0, -91.0)]), \
             patch("router.views.routing.get_route", return_value={
                 "coordinates": [[-90.0, 40.0], [-91.0, 41.0]], "distance_miles": distance,
                 "leg_miles": [distance],
             }), \
             patch("router.views.corridor.filter_candidates", return_value=[]), \
             patch("router.views.routing.get_route_with_waypoints", return_value={
                 "coordinates": [[-90.0, 40.0], [-91.0, 41.0]], "distance_miles": sum(legs or [distance]),
                 "leg_miles": legs or [distance],
             }), \
             patch("router.views.stop_metrics.destination_fuel_price", return_value=4.0):
            stop_data = stops or []
            solver = Mock(return_value={
                "feasible": feasible, "stops": stop_data,
                "total_fuel_cost": 50.0 if feasible else 0.0,
                "infeasible_reason": None if feasible else "unreachable",
                "num_stops": len(stop_data), "avg_price_per_gallon": 4.0 if stop_data else 0.0,
                "total_detour_miles": 0.0,
            })
            return views._run_pipeline({"start": "A", "finish": "B", "starting_range_miles": starting_range}, solver).data

    with_stops = run(800, 500, True, [{"lat": 40.5, "lon": -90.5, "price_per_gallon": 5.0,
                                      "name": "Stop", "city": "Somewhere", "state": "ST",
                                      "distance_into_trip_miles": 300.0,
                                      "distance_from_route_miles": 0.0}], [300.0, 200.0])
    assert (with_stops["fuel_left_at_finish_miles"], with_stops["finish_top_up_gallons"],
            with_stops["finish_top_up_cost"], with_stops["total_cost_with_top_up"]) == (300, 20, 80, 230)

    no_stops = run(100, 300, True)
    assert (no_stops["fuel_left_at_finish_miles"], no_stops["finish_top_up_gallons"],
            no_stops["finish_top_up_cost"], no_stops["total_cost_with_top_up"]) == (200, 30, 120, 120)

    partial_start = run(100, 200, True)
    assert (partial_start["fuel_left_at_finish_miles"], partial_start["finish_top_up_gallons"],
            partial_start["finish_top_up_cost"], partial_start["total_cost_with_top_up"]) == (100, 40, 160, 160)

    infeasible = run(800, 500, False)
    assert all(infeasible[key] is None for key in (
        "fuel_left_at_finish_miles", "finish_top_up_gallons", "finish_top_up_cost", "total_cost_with_top_up"
    ))
