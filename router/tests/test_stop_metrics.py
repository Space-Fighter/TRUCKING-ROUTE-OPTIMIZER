from unittest.mock import patch

from router.services.stop_metrics import destination_fuel_price, fuel_warning_for_legs, reprice_with_real_legs, usable_start_range
from router.services.route_geometry import simplify_route


def test_reprice_uses_purchased_legs_and_does_not_charge_final_leg():
    stops = [
        {"price_per_gallon": 4.0, "distance_from_route_miles": 0.2},
        {"price_per_gallon": 5.0, "distance_from_route_miles": 0.3},
    ]

    result = reprice_with_real_legs(stops, [100.0, 200.0, 60.0], 500.0)

    assert stops[0]["gallons_purchased"] == 10.0
    assert stops[0]["cost"] == 40.0
    assert stops[1]["gallons_purchased"] == 20.0
    assert stops[1]["cost"] == 100.0
    assert result["total_fuel_cost"] == 140.0
    assert result["num_stops"] == 2


def test_start_range_reserve_never_exceeds_available_fuel(settings):
    settings.FUEL_RESERVE_MILES = 10
    assert usable_start_range(500) == 490
    assert usable_start_range(15) == 10
    assert usable_start_range(9.85) == 9.85


def test_reprice_clamps_top_up_when_starting_range_exceeds_capacity():
    stops = [{"price_per_gallon": 4.0, "distance_from_route_miles": 0.0}]

    result = reprice_with_real_legs(stops, [100.0, 20.0], 800.0)

    assert stops[0]["gallons_purchased"] == 10.0
    assert result["total_fuel_cost"] == 40.0


def test_reprice_top_ups_first_stop_for_partial_start_only():
    stops = [
        {"price_per_gallon": 4.0, "distance_from_route_miles": 0.0},
        {"price_per_gallon": 5.0, "distance_from_route_miles": 0.0},
    ]
    result = reprice_with_real_legs(stops, [100.0, 200.0, 60.0], 150.0)
    assert stops[0]["gallons_purchased"] == 45.0
    assert stops[0]["cost"] == 180.0
    assert stops[1]["gallons_purchased"] == 20.0
    assert stops[1]["cost"] == 100.0
    assert result["total_fuel_cost"] == 280.0


def test_real_leg_warning_identifies_over_range_stop_and_finish():
    warning = fuel_warning_for_legs([501.4, 400.0, 500.8], 500.0)

    assert "to stop 1 is 501.4 mi, 1.4 mi more" in warning
    assert "to finish is 500.8 mi, 0.8 mi more" in warning


def test_route_simplifier_preserves_shape_and_endpoints():
    route = [[0, 0], [0.001, 0.000001], [0.002, 0]]
    simplified = simplify_route(route, tolerance_miles=0.05)
    assert simplified[0] == route[0]
    assert simplified[-1] == route[-1]
    assert len(simplified) == 2


def test_destination_fuel_price_averages_all_stations_within_40_miles():
    stations = [
        {"lat": 40.0, "lon": -90.0, "price_per_gallon": 3.0},
        {"lat": 40.2, "lon": -90.0, "price_per_gallon": 5.0},
        {"lat": 42.0, "lon": -90.0, "price_per_gallon": 9.0},
    ]
    with patch("router.services.stop_metrics.station_store.get_stations", return_value=stations):
        assert destination_fuel_price(40.0, -90.0) == 4.0


def test_destination_fuel_price_falls_back_to_five_nearest_stations():
    stations = [
        {"lat": 40.0 + i * 0.1, "lon": -90.0, "price_per_gallon": float(i + 1)}
        for i in range(6)
    ]
    with patch("router.services.stop_metrics.station_store.get_stations", return_value=stations):
        assert destination_fuel_price(0.0, 0.0) == 3.0
