"""Build round-trip and multi-city chained fuel benchmark scenarios."""
import json
import statistics
import time

from django.conf import settings
from django.core.management.base import BaseCommand

from router.exceptions import UpstreamServiceError
from router.management.commands.build_benchmark_routes import HUB_CITIES, _select_routes, _solve_and_render
from router.services import baseline_graph, corridor, fuel_graph, geocoding, routing, station_store, route_geometry


def _percent_saved(optimal, baseline):
    return ((baseline - optimal) / baseline * 100.0) if baseline else 0.0


class Command(BaseCommand):
    help = "Build chained round-trip and multi-city benchmark scenarios."

    def handle(self, *args, **options):
        stations = station_store.get_stations()
        coords = {}
        for city, approx in HUB_CITIES.items():
            try:
                coords[city] = geocoding.geocode(city)
            except UpstreamServiceError:
                coords[city] = approx
            time.sleep(0.2)

        entries = []
        routes = _select_routes()
        for start, finish, approx_distance, _band in routes:
            if approx_distance <= 500:
                continue
            for repeats in (1, 3):
                cities = [start, finish] * repeats + [start]
                entries.append(self._build_entry("round_trip", cities, coords, stations))

        # Ten deterministic 3–4 city cycles drawn from the same benchmark hub list.
        hubs = list(HUB_CITIES)
        for i in range(10):
            size = 3 + (i % 2)
            selected = [hubs[(i * 2 + j * 3) % len(hubs)] for j in range(size)]
            if len(set(selected)) != len(selected):
                selected = list(dict.fromkeys(selected))
            cities = selected + [selected[0]]
            entries.append(self._build_entry("multi_city", cities, coords, stations))

        out_path = settings.BASE_DIR / "data" / "benchmark_round_trips.json"
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(entries, f, indent=1)
        self._summary(entries)
        self.stdout.write(self.style.SUCCESS(f"wrote {len(entries)} entries to {out_path}"))

    def _build_entry(self, kind, cities, coords, stations):
        algorithms = {
            "optimal": {"solve": fuel_graph.solve, "fuel_at_start": settings.DEFAULT_RANGE_MILES, "cost": 0.0, "legs": []},
            "baseline": {"solve": baseline_graph.solve, "fuel_at_start": settings.DEFAULT_RANGE_MILES, "cost": 0.0, "legs": []},
        }
        entry = {"type": kind, "cities": cities, "round_trips": (len(cities) - 1) // 2 if kind == "round_trip" else None,
                 "legs": [], "feasible": True, "reason": None}
        final_candidates = []
        for start, finish in zip(cities, cities[1:]):
            try:
                base_route = routing.get_route(coords[start], coords[finish])
            except UpstreamServiceError as exc:
                entry.update(feasible=False, reason=f"route {start}->{finish} failed: {exc}")
                break
            candidates = corridor.filter_candidates(base_route["coordinates"], stations, settings.CORRIDOR_WIDTH_MILES)
            final_candidates = candidates
            leg_record = {"start": start, "finish": finish, "distance_miles": round(base_route["distance_miles"], 1), "results": {}}
            for key, state in algorithms.items():
                if state.get("failed"):
                    continue
                result = _solve_and_render(state["solve"], candidates, base_route["distance_miles"],
                                           coords[start], coords[finish], state["fuel_at_start"],
                                           base_route["leg_miles"])
                if not result["feasible"]:
                    entry.update(feasible=False, reason=result["infeasible_reason"])
                range_start = state["fuel_at_start"]
                if result["feasible"]:
                    range_end = (settings.DEFAULT_RANGE_MILES - result["last_leg_miles"]
                                 if result["num_stops"] else range_start - result["distance_miles"])
                    range_end = max(0.0, range_end)
                else:
                    range_end = None
                leg_record["results"][key] = {
                    "feasible": result["feasible"], "stops": result["fuel_stops"]["features"],
                    "cost": result["total_fuel_cost"], "fuel_at_start": round(range_start, 2),
                    "fuel_at_end": round(range_end, 2) if range_end is not None else None,
                    "distance_miles": result["distance_miles"], "fuel_warning": result["fuel_warning"],
                    "route": {"type": "LineString", "coordinates": route_geometry.simplify_route(result["route_coordinates"] or base_route["coordinates"])},
                }
                state["cost"] += result["total_fuel_cost"]
                state["fuel_at_start"] = range_end if range_end is not None else 0.0
                if not result["feasible"]:
                    state["failed"] = True
            entry["legs"].append(leg_record)
            if all(state.get("failed") for state in algorithms.values()):
                break

        if entry["feasible"] and entry["legs"]:
            final_city = cities[-1]
            for key, state in algorithms.items():
                nearby = [s for s in final_candidates if corridor.haversine_miles(
                    s["lat"], s["lon"], *coords[final_city]) <= 40]
                prices = [s["price_per_gallon"] for s in (nearby or final_candidates)]
                average_price = sum(prices) / len(prices) if prices else 0.0
                gallons = max(0.0, settings.DEFAULT_RANGE_MILES - state["fuel_at_start"]) / settings.MILES_PER_GALLON
                state["cost"] += gallons * average_price
                state["return_full_cost"] = gallons * average_price
            entry["optimal_total_cost"] = round(algorithms["optimal"]["cost"], 2)
            entry["baseline_total_cost"] = round(algorithms["baseline"]["cost"], 2)
            entry["total_costs"] = {
                "optimal": entry["optimal_total_cost"], "baseline": entry["baseline_total_cost"],
                "optimal_return_full_cost": round(algorithms["optimal"].get("return_full_cost", 0.0), 2),
                "baseline_return_full_cost": round(algorithms["baseline"].get("return_full_cost", 0.0), 2),
            }
            entry["percent_saved"] = round(_percent_saved(entry["optimal_total_cost"], entry["baseline_total_cost"]), 2)
        elif entry["legs"]:
            entry["optimal_total_cost"] = round(algorithms["optimal"]["cost"], 2)
            entry["baseline_total_cost"] = round(algorithms["baseline"]["cost"], 2)
            entry["total_costs"] = {"optimal": entry["optimal_total_cost"], "baseline": entry["baseline_total_cost"]}
        return entry

    def _summary(self, entries):
        groups = {
            "1 round trip": [e for e in entries if e["type"] == "round_trip" and e.get("round_trips") == 1],
            "3 round trips": [e for e in entries if e["type"] == "round_trip" and e.get("round_trips") == 3],
            "multi-city chains": [e for e in entries if e["type"] == "multi_city"],
        }
        for label, group in groups.items():
            values = [e["percent_saved"] for e in group if e.get("feasible") and "percent_saved" in e]
            if values:
                self.stdout.write(f"{label}: mean {statistics.mean(values):.2f}%, median {statistics.median(values):.2f}% (n={len(values)})")
            else:
                self.stdout.write(f"{label}: no feasible entries")
