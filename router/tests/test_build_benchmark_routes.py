from router.management.commands.build_benchmark_routes import _solve_and_render


def test_explicit_zero_starting_range_is_not_replaced_with_full_tank():
    received = []

    def solve(candidates, distance_miles, starting_range_miles):
        received.append(starting_range_miles)
        return {
            "feasible": False,
            "stops": [],
            "total_fuel_cost": 0.0,
            "infeasible_reason": "no route",
            "num_stops": 0,
            "avg_price_per_gallon": 0.0,
            "total_detour_miles": 0.0,
        }

    _solve_and_render(solve, [], 100.0, (41.0, -87.0), (39.0, -104.0), 0.0)

    assert received == [0.0]
