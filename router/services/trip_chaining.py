"""Shared per-leg runner for chained trips and chained benchmarks."""
from __future__ import annotations

import hashlib
import json

from django.conf import settings

from router.exceptions import UpstreamServiceError
from router.services import corridor, routing, stop_metrics, station_store


def _station_feature(stop):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [stop["lon"], stop["lat"]]},
        "properties": {
            "name": stop["name"], "city": stop["city"], "state": stop["state"],
            "price_per_gallon": stop["price_per_gallon"],
            "distance_into_trip_miles": round(stop["distance_into_trip_miles"], 1),
            "gallons_purchased": round(stop["gallons_purchased"], 2),
            "cost": round(stop["cost"], 2),
        },
    }


def run_chained_trip(cities, coords, starting_range_miles, solve, *, route_fn=None, stations=None,
                     route_cache=None, candidate_cache=None):
    """Run each city pair independently, carrying remaining fuel between legs.

    ``route_fn`` is injectable for tests. Calls are memoized by the complete
    ordered waypoint list for the lifetime of this invocation.
    """
    route_fn = route_fn or routing._request_route
    stations = station_store.get_stations() if stations is None else stations
    route_cache = route_cache if route_cache is not None else {}
    candidate_cache = candidate_cache if candidate_cache is not None else {}
    routes = {}
    calls = 0

    def get_route(points):
        nonlocal calls
        key = tuple((round(lat, 6), round(lon, 6)) for lat, lon in points)
        if key not in route_cache:
            route_cache[key] = route_fn(points)
            calls += 1
        return route_cache[key]

    side = {
        "feasible": True, "infeasible_reason": None, "total_fuel_cost": 0.0,
        "return_full_cost": 0.0, "num_stops": 0, "avg_price_per_gallon": 0.0,
        "total_detour_miles": 0.0, "legs": [],
    }
    range_left = starting_range_miles
    base_routes = [get_route([coords[a], coords[b]]) for a, b in zip(cities, cities[1:])]
    total_distance = 0.0
    gallons_total = cost_total = 0.0
    final_candidates = []
    for leg_index, ((start, finish), base) in enumerate(zip(zip(cities, cities[1:]), base_routes)):
        try:
            distance = base["distance_miles"]
            candidate_key = tuple((round(lon, 6), round(lat, 6)) for lon, lat in base["coordinates"])
            if candidate_key not in candidate_cache:
                candidate_cache[candidate_key] = corridor.filter_candidates(
                    base["coordinates"], stations, settings.CORRIDOR_WIDTH_MILES
                )
            candidates = candidate_cache[candidate_key]
            final_candidates = candidates
            plan = solve(candidates, distance, range_left)
            final = base
            if plan["feasible"] and plan["stops"]:
                points = [coords[start]] + [(s["lat"], s["lon"]) for s in plan["stops"]] + [coords[finish]]
                final = get_route(points)
                plan.update(stop_metrics.reprice_with_real_legs(
                    plan["stops"], final["leg_miles"], range_left
                ))
                plan["total_detour_miles"] = final["distance_miles"] - distance
            total_distance += final["distance_miles"]
            warning = (
                stop_metrics.fuel_warning_for_legs(final["leg_miles"], range_left)
                if plan["feasible"] else None
            )
            feasible = plan["feasible"]
            end_range = None
            if feasible:
                end_range = (
                    settings.DEFAULT_RANGE_MILES - final["leg_miles"][-1]
                    if plan["stops"] else range_left - distance
                )
                end_range = max(0.0, end_range)
            else:
                side["feasible"] = False
                side["infeasible_reason"] = plan["infeasible_reason"]

            waypoints = [coords[start]] + [(s["lat"], s["lon"]) for s in plan["stops"]] + [coords[finish]]
            route_key = hashlib.sha256(json.dumps(waypoints, separators=(",", ":")).encode()).hexdigest()[:20]
            routes.setdefault(route_key, final["coordinates"])
            features = [_station_feature(s) for s in plan["stops"]]
            side["legs"].append({
                "from": start, "to": finish, "distance_miles": round(final["distance_miles"], 2),
                "start_range_miles": round(range_left, 2),
                "end_range_miles": round(end_range, 2) if end_range is not None else None,
                "fuel_cost": round(plan["total_fuel_cost"], 2), "num_stops": plan["num_stops"],
                "fuel_warning": warning, "route_id": route_key,
                "fuel_stops": {"type": "FeatureCollection", "features": features},
            })
            side["total_fuel_cost"] += plan["total_fuel_cost"]
            side["num_stops"] += plan["num_stops"]
            side["total_detour_miles"] += plan["total_detour_miles"]
            gallons_total += sum(s["gallons_purchased"] for s in plan["stops"])
            cost_total += sum(s["cost"] for s in plan["stops"])
            if not feasible:
                break
            range_left = end_range
        except UpstreamServiceError:
            raise

    if not side["feasible"]:
        total_distance += sum(route["distance_miles"] for route in base_routes[leg_index + 1:])

    if side["feasible"]:
        end_coord = coords[cities[-1]]
        close = [s for s in final_candidates if corridor.haversine_miles(
            s["lat"], s["lon"], *end_coord
        ) <= 40]
        prices = [s["price_per_gallon"] for s in (close or final_candidates)]
        avg_price = sum(prices) / len(prices) if prices else 0.0
        side["return_full_cost"] = max(0.0, settings.DEFAULT_RANGE_MILES - range_left) / settings.MILES_PER_GALLON * avg_price
        side["total_fuel_cost"] += side["return_full_cost"]
    side["avg_price_per_gallon"] = cost_total / gallons_total if gallons_total else 0.0
    side["total_fuel_cost"] = round(side["total_fuel_cost"], 2)
    side["return_full_cost"] = round(side["return_full_cost"], 2)
    side["total_detour_miles"] = round(side["total_detour_miles"], 2)
    side["_range_left"] = range_left if side["feasible"] else None
    side["_osrm_call_count"] = calls
    side["_routes"] = routes
    return side, round(total_distance, 2)
