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
        "estimated_total_fuel_cost", "feasible", "infeasible_reason", "fuel_warning",
        "num_stops", "avg_price_per_gallon", "total_detour_miles", "elapsed_ms",
        "osrm_call_count",
    }
