"""Metrics computed from a solver's chosen stops list.

fuel_graph.solve and baseline_graph.solve produce the same `stops` shape (a
station dict plus `gallons_purchased` and `cost`) regardless of which decision
rule picked them, so this computation is identical for either algorithm's
output — kept in one place rather than duplicated between the two modules.
"""
from django.conf import settings


def reprice_with_real_legs(stops: list[dict], leg_miles: list[float], starting_range_miles: float) -> dict:
    """Reprice stops using OSRM legs, including the initial tank top-up."""
    for i, stop in enumerate(stops):
        gallons = leg_miles[i] / settings.MILES_PER_GALLON
        if i == 0:
            gallons += max(0.0, settings.DEFAULT_RANGE_MILES - starting_range_miles) / settings.MILES_PER_GALLON
        stop["gallons_purchased"] = gallons
        stop["cost"] = gallons * stop["price_per_gallon"]
    return {"total_fuel_cost": sum(s["cost"] for s in stops), **compute(stops)}


def starting_fuel_infeasible_reason(candidates, starting_range_miles: float) -> str:
    """Explain when the initial tank cannot reach any available corridor station."""
    if not candidates:
        return (
            f"starting fuel ({starting_range_miles:g} mi) can't reach any station; "
            "no stations are within the route corridor"
        )
    nearest = min(
        c["distance_into_trip_miles"] + c["distance_from_route_miles"]
        for c in candidates
    )
    return (
        f"starting fuel ({starting_range_miles:g} mi) can't reach any station; "
        f"nearest is {nearest:.1f} mi away incl. detour"
    )


def compute(stops: list[dict]) -> dict:
    """Returns {"num_stops", "avg_price_per_gallon", "total_detour_miles"}.

    avg_price_per_gallon is weighted by gallons purchased at each stop, not a
    flat average of the stops' sticker prices — a 2-gallon top-off at an
    expensive station shouldn't count as much as a 40-gallon fill at a cheap
    one. 0.0 when there are no stops (nothing was purchased, so there's no
    price to average).
    """
    num_stops = len(stops)
    total_gallons = sum(s["gallons_purchased"] for s in stops)
    if total_gallons > 0:
        avg_price_per_gallon = sum(
            s["gallons_purchased"] * s["price_per_gallon"] for s in stops
        ) / total_gallons
    else:
        avg_price_per_gallon = 0.0
    total_detour_miles = sum(s["distance_from_route_miles"] for s in stops)
    return {
        "num_stops": num_stops,
        "avg_price_per_gallon": avg_price_per_gallon,
        "total_detour_miles": total_detour_miles,
    }


EMPTY = {"num_stops": 0, "avg_price_per_gallon": 0.0, "total_detour_miles": 0.0}
