"""Build the deduplicated multi-leg benchmark snapshot."""
import hashlib
import json
import re
import statistics
import time
from datetime import datetime, timezone

from django.conf import settings
from django.core.management.base import BaseCommand

from router.exceptions import UpstreamServiceError
from router.management.commands.build_benchmark_routes import HUB_CITIES, _solve_and_render
from router.services import baseline_graph, corridor, fuel_graph, geocoding, route_geometry, routing, station_store

REPEATS = (1, 2, 4, 6)


def _route_id(waypoints):
    raw = json.dumps(waypoints, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:20]


def _slug(city):
    return re.sub(r"[^a-z0-9]+", "-", city.lower()).strip("-")


def _summary_record(trips):
    values = [t["pct_saved"] for t in trips if t["pct_saved"] is not None]
    return {
        "n": len(values),
        "mean_pct_saved": round(statistics.mean(values), 2) if values else 0.0,
        "median_pct_saved": round(statistics.median(values), 2) if values else 0.0,
        "total_saved": round(sum(
            t["baseline"]["total_fuel_cost"] - t["optimal"]["total_fuel_cost"]
            for t in trips if t["optimal"]["feasible"] and t["baseline"]["feasible"]
        ), 2),
        "infeasible_optimal": sum(not t["optimal"]["feasible"] for t in trips),
        "infeasible_baseline": sum(not t["baseline"]["feasible"] for t in trips),
    }


def _empty_side(solve, starting_range):
    return {
        "solve": solve, "feasible": True, "infeasible_reason": None,
        "total_fuel_cost": 0.0, "return_full_cost": 0.0, "num_stops": 0,
        "avg_price_per_gallon": 0.0, "total_detour_miles": 0.0,
        "legs": [], "range": starting_range, "stop_gallons": 0.0, "stop_cost": 0.0,
    }


class Command(BaseCommand):
    help = "Build round-trip x1/x2/x4/x6 and multi-city benchmark data."

    def handle(self, *args, **options):
        one_way_path = settings.BASE_DIR / "data" / "benchmark_routes.json"
        with open(one_way_path, encoding="utf-8") as f:
            one_way = json.load(f)
        coords = {}
        for city, approximate in HUB_CITIES.items():
            try:
                coords[city] = geocoding.geocode(city)
            except UpstreamServiceError as exc:
                self.stdout.write(self.style.WARNING(f"geocode failed for {city}; using hub coordinates: {exc}"))
                coords[city] = approximate
            time.sleep(0.2)

        stations = station_store.get_stations()
        route_store, trips = {}, []
        pairs = [e for e in one_way if e["distance_miles"] > 500]
        for pair in pairs:
            a, b = pair["start"], pair["finish"]
            for repeats in REPEATS:
                chain = [a, b] * repeats + [a]
                trip_id = f"rt-x{repeats}-{_slug(a)}-{_slug(b)}-s500"
                trips.append(self._build_trip("round_trip", repeats, chain, 500.0,
                                               trip_id, coords, stations, route_store))

        partial_pairs = []
        for band in ("medium", "long", "very_long"):
            partial_pairs.extend([e for e in pairs if e.get("band") == band][:2])
        for pair in partial_pairs:
            a, b = pair["start"], pair["finish"]
            for repeats in (1, 2):
                chain = [a, b] * repeats + [a]
                trip_id = f"rt-x{repeats}-{_slug(a)}-{_slug(b)}-s150"
                trips.append(self._build_trip("round_trip", repeats, chain, 150.0,
                                               trip_id, coords, stations, route_store))

        hubs = list(HUB_CITIES)
        for i in range(10):
            size = 3 + i % 2
            selected = list(dict.fromkeys(hubs[(i * 2 + j * 3) % len(hubs)] for j in range(size)))
            chain = selected + [selected[0]]
            trip_id = f"mc-{i + 1:02d}-{_slug(chain[0])}-s500"
            trips.append(self._build_trip("multi_city", None, chain, 500.0,
                                           trip_id, coords, stations, route_store))

        summary = self._summaries(trips, one_way)
        payload = {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "routes": route_store,
            "summary": summary,
            "trips": trips,
        }
        out = settings.BASE_DIR / "data" / "benchmark_round_trips.json"
        with open(out, "w", encoding="utf-8") as f:
            json.dump(payload, f, separators=(",", ":"))
        for group, values in summary.items():
            self.stdout.write(
                f"{group}: n={values['n']}, mean={values['mean_pct_saved']:.2f}%, "
                f"median={values['median_pct_saved']:.2f}%, total_saved={values['total_saved']:.2f}, "
                f"infeasible_optimal={values['infeasible_optimal']}, "
                f"infeasible_baseline={values['infeasible_baseline']}"
            )
        self.stdout.write(self.style.SUCCESS(
            f"wrote {len(trips)} trips and {len(route_store)} unique route lines "
            f"to {out} ({out.stat().st_size:,} bytes)"
        ))

    def _build_trip(self, kind, repeats, chain, starting_range, trip_id, coords, stations, route_store):
        sides = {
            "optimal": _empty_side(fuel_graph.solve, starting_range),
            "baseline": _empty_side(baseline_graph.solve, starting_range),
        }
        total_distance = 0.0
        final_candidates = []
        for start, finish in zip(chain, chain[1:]):
            try:
                base = routing.get_route(coords[start], coords[finish])
            except UpstreamServiceError as exc:
                for side in sides.values():
                    if side["feasible"]:
                        side["feasible"] = False
                        side["infeasible_reason"] = f"route {start}->{finish} failed: {exc}"
                break
            total_distance += base["distance_miles"]
            candidates = corridor.filter_candidates(base["coordinates"], stations, settings.CORRIDOR_WIDTH_MILES)
            final_candidates = candidates
            for name, side in sides.items():
                if not side["feasible"]:
                    continue
                start_range = side["range"]
                try:
                    result = _solve_and_render(
                        side["solve"], candidates, base["distance_miles"], coords[start], coords[finish],
                        start_range, base["leg_miles"],
                    )
                except UpstreamServiceError as exc:
                    side["feasible"] = False
                    side["infeasible_reason"] = f"route through stops for {start}->{finish} failed: {exc}"
                    continue
                if not result["feasible"]:
                    side["feasible"] = False
                    side["infeasible_reason"] = result["infeasible_reason"]
                    end_range = None
                else:
                    end_range = (
                        settings.DEFAULT_RANGE_MILES - result["last_leg_miles"]
                        if result["num_stops"] else start_range - result["distance_miles"]
                    )
                    end_range = max(0.0, end_range)

                features = result["fuel_stops"]["features"]
                station_points = [[f["geometry"]["coordinates"][1], f["geometry"]["coordinates"][0]] for f in features]
                waypoints = [list(coords[start]), *station_points, list(coords[finish])]
                route_key = _route_id(waypoints)
                route_store.setdefault(
                    route_key,
                    route_geometry.simplify_route(result["route_coordinates"] or base["coordinates"]),
                )
                side["legs"].append({
                    "from": start, "to": finish,
                    "distance_miles": round(result["distance_miles"], 2),
                    "start_range_miles": round(start_range, 2),
                    "end_range_miles": round(end_range, 2) if end_range is not None else None,
                    "fuel_cost": round(result["total_fuel_cost"], 2),
                    "num_stops": result["num_stops"], "fuel_warning": result["fuel_warning"],
                    "route_id": route_key, "fuel_stops": result["fuel_stops"],
                })
                side["total_fuel_cost"] += result["total_fuel_cost"]
                side["num_stops"] += result["num_stops"]
                side["total_detour_miles"] += result["total_detour_miles"]
                for feature in features:
                    p = feature["properties"]
                    side["stop_gallons"] += p["gallons_purchased"]
                    side["stop_cost"] += p["cost"]
                if end_range is not None:
                    side["range"] = end_range

        for side in sides.values():
            if side["feasible"]:
                close = [s for s in final_candidates if corridor.haversine_miles(
                    s["lat"], s["lon"], *coords[chain[-1]]
                ) <= 40]
                prices = [s["price_per_gallon"] for s in (close or final_candidates)]
                avg = sum(prices) / len(prices) if prices else 0.0
                side["return_full_cost"] = (
                    max(0.0, settings.DEFAULT_RANGE_MILES - side["range"])
                    / settings.MILES_PER_GALLON * avg
                )
                side["total_fuel_cost"] += side["return_full_cost"]
            gallons = side.pop("stop_gallons")
            stop_cost = side.pop("stop_cost")
            side["avg_price_per_gallon"] = round(stop_cost / gallons, 2) if gallons else 0.0
            side["total_detour_miles"] = round(side["total_detour_miles"], 2)
            side["return_full_cost"] = round(side["return_full_cost"], 2)
            side["total_fuel_cost"] = round(side["total_fuel_cost"], 2)
            side.pop("solve")
            side.pop("range")

        optimal, baseline = sides["optimal"], sides["baseline"]
        pct = None
        if optimal["feasible"] and baseline["feasible"] and baseline["total_fuel_cost"] > 0:
            pct = (baseline["total_fuel_cost"] - optimal["total_fuel_cost"]) / baseline["total_fuel_cost"] * 100
        return {
            "id": trip_id, "kind": kind, "repeats": repeats,
            "starting_range_miles": float(starting_range), "cities": chain,
            "total_distance_miles": round(total_distance, 2),
            "pct_saved": round(pct, 2) if pct is not None else None,
            "optimal": optimal, "baseline": baseline,
        }

    @staticmethod
    def _summaries(trips, one_way):
        groups = {
            f"one_way@{r}": [] for r in (500, 50, 150, 300)
        }
        groups.update({
            f"round_trip_x{r}@{fuel}": []
            for fuel, repeats in ((500, REPEATS), (150, (1, 2)))
            for r in repeats
        })
        groups["multi_city@500"] = []
        for e in one_way:
            fuel = int(e.get("starting_range_miles", 500))
            group = f"one_way@{fuel}"
            if group not in groups:
                continue
            opt, base = e["optimal"], e["baseline"]
            pct = None
            if opt["feasible"] and base["feasible"] and base["total_fuel_cost"] > 0:
                pct = (base["total_fuel_cost"] - opt["total_fuel_cost"]) / base["total_fuel_cost"] * 100
            groups[group].append({"pct_saved": pct, "optimal": opt, "baseline": base})
        for trip in trips:
            group = (
                f"multi_city@{int(trip['starting_range_miles'])}"
                if trip["kind"] == "multi_city"
                else f"round_trip_x{trip['repeats']}@{int(trip['starting_range_miles'])}"
            )
            groups.setdefault(group, []).append(trip)
        return {group: _summary_record(values) for group, values in groups.items()}
