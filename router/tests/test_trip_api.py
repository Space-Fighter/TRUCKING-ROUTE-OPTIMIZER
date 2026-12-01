from unittest.mock import patch

from django.test import Client
from router.services.trip_chaining import run_chained_trip


def test_trip_endpoint_validates_city_count_and_starting_range():
    client = Client()
    for body in (
        {"cities": ["Chicago, IL"]},
        {"cities": [f"City {i}" for i in range(14)]},
        {"cities": ["Chicago, IL", "Denver, CO"], "starting_range_miles": 800},
    ):
        response = client.post("/api/trip/", body, content_type="application/json")
        assert response.status_code == 400


@patch("router.views.geocoding.geocode", side_effect=lambda city: (41.0, -87.0) if city == "A" else (39.0, -105.0))
@patch("router.services.trip_chaining.station_store.get_stations", return_value=[{"id": 1}])
@patch("router.services.trip_chaining.corridor.filter_candidates", return_value=[{
    "lat": 41.0, "lon": -87.0, "price_per_gallon": 4.0,
    "distance_into_trip_miles": 100.0, "distance_from_route_miles": 0.0,
}])
@patch("router.services.trip_chaining.stop_metrics.destination_fuel_price", return_value=4.0)
@patch("router.services.trip_chaining.routing._request_route")
def test_trip_endpoint_carries_fuel_refills_and_memoizes_repeated_osrm_legs(route, _price, _corridor, _stations, _geocode):
    def fake_route(points):
        distance = 100.0 * (len(points) - 1)
        return {
            "coordinates": [[-87.0, 41.0], [-105.0, 39.0]],
            "distance_miles": distance,
            "leg_miles": [distance / (len(points) - 1)] * (len(points) - 1),
        }
    route.side_effect = fake_route
    response = Client().post(
        "/api/trip/",
        {"cities": ["A", "B", "A", "B", "A"]},
        content_type="application/json",
    )
    assert response.status_code == 200, response.content
    payload = response.json()
    assert [leg["start_range_miles"] for leg in payload["legs"]] == [500, 400, 300, 200]
    assert [leg["end_range_miles"] for leg in payload["legs"]] == [400, 300, 200, 100]
    assert payload["osrm_call_count"] == 2
    assert route.call_count == 2
    assert payload["return_full_cost"] == 160
    assert payload["trip_fuel_cost"] == payload["total_fuel_cost"] - payload["return_full_cost"]


def test_chain_service_preserves_zero_fuel_and_never_goes_negative():
    seen_ranges = []

    def route(points):
        return {
            "coordinates": [[points[0][1], points[0][0]], [points[-1][1], points[-1][0]]],
            "distance_miles": 500.0, "leg_miles": [500.0],
        }

    def solver(candidates, distance, starting_range):
        seen_ranges.append(starting_range)
        return {
            "feasible": True, "stops": [], "total_fuel_cost": 0.0,
            "infeasible_reason": None, "num_stops": 0,
            "avg_price_per_gallon": 0.0, "total_detour_miles": 0.0,
        }

    side, _ = run_chained_trip(
        ["A", "B", "A"], {"A": (40.0, -90.0), "B": (41.0, -91.0)},
        500.0, solver, route_fn=route, stations=[],
    )
    assert seen_ranges == [500.0, 0.0]
    assert [leg["end_range_miles"] for leg in side["legs"]] == [0.0, 0.0]


def test_infeasible_chain_leg_has_no_fuel_warning():
    def route(points):
        return {
            "coordinates": [[points[0][1], points[0][0]], [points[-1][1], points[-1][0]]],
            "distance_miles": 823.2, "leg_miles": [823.2],
        }

    def infeasible_solver(*args):
        return {
            "feasible": False, "stops": [], "total_fuel_cost": 0.0,
            "infeasible_reason": "starting range too low", "num_stops": 0,
            "avg_price_per_gallon": 0.0, "total_detour_miles": 0.0,
        }

    side, _ = run_chained_trip(
        ["A", "B"], {"A": (40.0, -90.0), "B": (41.0, -91.0)},
        9.8, infeasible_solver, route_fn=route, stations=[],
    )
    assert side["legs"][0]["fuel_warning"] is None
