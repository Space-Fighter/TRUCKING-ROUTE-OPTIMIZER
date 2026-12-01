from router.services.stop_metrics import reprice_with_real_legs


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
