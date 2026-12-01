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
from router.management.commands.build_benchmark_routes import HUB_CITIES
from router.services import baseline_graph, fuel_graph, geocoding, route_geometry, routing, station_store
from router.services.trip_chaining import run_chained_trip

REPEATS = (1, 2, 3, 4)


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
            t["baseline"].get(t.get("summary_cost_key", "total_fuel_cost"), 0) -
            t["optimal"].get(t.get("summary_cost_key", "total_fuel_cost"), 0)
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
    help = "Build round-trip x1/x2/x3/x4 and multi-city benchmark data."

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
        self.route_memo = {}
        self.candidate_memo = {}
        route_store, trips = {}, []
        # Every full-tank pair gets round trips, including short ones: a 300 mi
        # route needs no stop one-way, but its round trips do, so they still
        # compare the two solvers. Partial-fuel copies duplicate the same pair.
        pairs = [e for e in one_way if e.get("starting_range_miles", 500) == 500]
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
        optimal, distance = run_chained_trip(
            chain, coords, starting_range, fuel_graph.solve, stations=stations,
            route_fn=routing.get_route_with_waypoints, route_cache=self.route_memo,
            candidate_cache=self.candidate_memo,
        )
        baseline, _ = run_chained_trip(
            chain, coords, starting_range, baseline_graph.solve, stations=stations,
            route_fn=routing.get_route_with_waypoints, route_cache=self.route_memo,
            candidate_cache=self.candidate_memo,
        )
        for side in (optimal, baseline):
            for route_id, line in side.pop("_routes").items():
                route_store.setdefault(route_id, route_geometry.simplify_route(line))
            side.pop("_range_left")
            side.pop("_osrm_call_count")
        pct = None
        if optimal["feasible"] and baseline["feasible"] and baseline["total_fuel_cost"] > 0:
            pct = (baseline["total_fuel_cost"] - optimal["total_fuel_cost"]) / baseline["total_fuel_cost"] * 100
        return {
            "id": trip_id, "kind": kind, "repeats": repeats,
            "starting_range_miles": float(starting_range), "cities": chain,
            "total_distance_miles": round(distance, 2),
            "pct_saved": round(pct, 2) if pct is not None else None,
            "optimal": optimal, "baseline": baseline,
        }

    @staticmethod
    def _summaries(trips, one_way):
        groups = {
            key: [] for r in (500, 50, 150, 300)
            for key in (f"one_way@{r}", f"one_way_with_top_up@{r}")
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
            for group_key, cost_key in ((group, "total_fuel_cost"),
                                        (group.replace("one_way@", "one_way_with_top_up@"), "total_cost_with_top_up")):
                pct = None
                no_trip_fuel = opt.get("total_fuel_cost", 0) == 0 and base.get("total_fuel_cost", 0) == 0
                if (opt["feasible"] and base["feasible"] and base.get(cost_key, 0) > 0
                        and not (cost_key == "total_cost_with_top_up" and no_trip_fuel)):
                    pct = (base[cost_key] - opt[cost_key]) / base[cost_key] * 100
                groups[group_key].append({"pct_saved": pct, "optimal": opt, "baseline": base,
                                          "summary_cost_key": cost_key})
        for trip in trips:
            group = (
                f"multi_city@{int(trip['starting_range_miles'])}"
                if trip["kind"] == "multi_city"
                else f"round_trip_x{trip['repeats']}@{int(trip['starting_range_miles'])}"
            )
            groups.setdefault(group, []).append(trip)
        return {group: _summary_record(values) for group, values in groups.items()}
