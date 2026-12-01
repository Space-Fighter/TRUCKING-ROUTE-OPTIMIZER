"""Metrics computed from a solver's chosen stops list.

fuel_graph.solve and baseline_graph.solve produce the same `stops` shape (a
station dict plus `gallons_purchased` and `cost`) regardless of which decision
rule picked them, so this computation is identical for either algorithm's
output — kept in one place rather than duplicated between the two modules.
"""
from django.conf import settings
from functools import lru_cache
from router.services import station_store
from router.services.corridor import haversine_miles


@lru_cache(maxsize=256)
def destination_fuel_price(lat: float, lon: float) -> float:
    """Average destination-area fuel price, shared by one-way and chained trips."""
    stations = station_store.get_stations()
    distances = [(s, haversine_miles(lat, lon, s["lat"], s["lon"])) for s in stations]
    nearby = [s for s, distance in distances if distance <= 40]
    if nearby:
        return sum(s["price_per_gallon"] for s in nearby) / len(nearby)
    nearest = [s for s, _ in sorted(distances, key=lambda item: item[1])[:5]]
    return sum(s["price_per_gallon"] for s in nearest) / len(nearest) if nearest else 0.0


def usable_start_range(starting_range_miles: float, reserve_miles: float | None = None) -> float:
    """Reachable range on the initial tank, without reserving more fuel than exists."""
    reserve = settings.FUEL_RESERVE_MILES if reserve_miles is None else reserve_miles
    return max(starting_range_miles - reserve, min(starting_range_miles, reserve))


def reprice_with_real_legs(stops: list[dict], leg_miles: list[float], starting_range_miles: float) -> dict:
    """Reprice stops using OSRM legs, including the initial tank top-up."""
    for i, stop in enumerate(stops):
        gallons = leg_miles[i] / settings.MILES_PER_GALLON
        if i == 0:
            gallons += max(0.0, settings.DEFAULT_RANGE_MILES - starting_range_miles) / settings.MILES_PER_GALLON
        stop["gallons_purchased"] = gallons
        stop["cost"] = gallons * stop["price_per_gallon"]
    return {"total_fuel_cost": sum(s["cost"] for s in stops), **compute(stops)}


def starting_fuel_infeasible_reason(candidates, starting_range_miles: float, reserve_miles: float = 0.0) -> str:
    """Explain when the initial tank cannot reach any available corridor station."""
    if not candidates:
        return (
            f"starting fuel ({starting_range_miles:.1f} mi) can't reach any station; "
            "no stations are within the route corridor"
        )
    nearest = min(
        c["distance_into_trip_miles"] + c["distance_from_route_miles"]
        for c in candidates
    )
    start_limit = usable_start_range(starting_range_miles, reserve_miles)
    reserve_note = (
        f" while keeping a {reserve_miles:g} mi reserve"
        if reserve_miles > 0 and start_limit < nearest <= starting_range_miles else ""
    )
    return (f"starting fuel ({starting_range_miles:.1f} mi) can't reach any station{reserve_note}; "
            f"nearest is {nearest:.1f} mi away incl. detour")


def fuel_warning_for_legs(leg_miles: list[float], starting_range_miles: float) -> str | None:
    """Warn when OSRM's actual legs exceed the fuel range used for the hop."""
    warnings = []
    for i, miles in enumerate(leg_miles):
        limit = starting_range_miles if i == 0 else settings.DEFAULT_RANGE_MILES
        if miles > limit:
            over = miles - limit
            destination = f"stop {i + 1}" if i < len(leg_miles) - 1 else "finish"
            warnings.append(f"real route to {destination} is {miles:.1f} mi, {over:.1f} mi more than available fuel")
    return "; ".join(warnings) or None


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
