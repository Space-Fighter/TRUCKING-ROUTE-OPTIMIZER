"""One-time (re-runnable) build of the baseline-vs-optimal benchmark sample.

Generates a distance-stratified sample of real US routes between
station-dense interstate hub cities, runs both fuel_graph.solve (optimal) and
baseline_graph.solve (simulated real-driver behavior) against the identical
route/candidate data for each one, and writes the whole sample to
data/benchmark_routes.json. That file is committed and read directly by the
frontend — it's static comparison data, not something computed at request
time. See .plans/baseline-comparison-benchmark-spec.md for the full design.

Usage: python manage.py build_benchmark_routes
"""
import itertools
import json
import time

from django.conf import settings
from django.core.management.base import BaseCommand

from router.exceptions import UpstreamServiceError
from router.services import baseline_graph, corridor, fuel_graph, geocoding, routing, station_store, stop_metrics, route_geometry
from router.views import _station_feature

# Station-dense interstate hub cities (from an analysis of
# data/stations_geocoded.csv: these are the top city/state pairs by station
# count), picked to span multiple corridor families (I-57/I-70, I-10, I-35,
# I-90, I-65, I-40, I-80/I-15, I-75, I-44) so the sample isn't accidentally
# biased toward one region's pricing. Coordinates are approximate city centers,
# used only to pre-sort candidate pairs into distance bands before the real
# OSRM call settles the actual distance.
HUB_CITIES = {
    "Effingham, IL": (39.1198, -88.5434),
    "Mount Vernon, IL": (38.3173, -88.9031),
    "Rockford, IL": (42.2711, -89.0940),
    "Indianapolis, IN": (39.7684, -86.1581),
    "Phoenix, AZ": (33.4484, -112.0740),
    "El Paso, TX": (31.7619, -106.4850),
    "San Antonio, TX": (29.4241, -98.4936),
    "Dallas, TX": (32.7767, -96.7970),
    "Amarillo, TX": (35.2220, -101.8313),
    "Oklahoma City, OK": (35.4676, -97.5164),
    "Spokane, WA": (47.6588, -117.4260),
    "Salt Lake City, UT": (40.7608, -111.8910),
    "Knoxville, TN": (35.9606, -83.9207),
    "Jacksonville, FL": (30.3322, -81.6557),
    "Joplin, MO": (37.0842, -94.5133),
}

# Straight-line (pre-filter) distance bands in miles. Real road distance from
# OSRM tends to run ~15-30% longer than straight-line over long intercity
# hauls, so these are shifted down from the spec's road-distance bands
# (<300 / 300-700 / 700-1200 / 1200+) accordingly. The actual OSRM distance —
# not this estimate — is what's stored and what determines each entry's
# reported `band`.
BAND_RANGES_STRAIGHT_LINE = {
    "short": (0, 260),
    "medium": (260, 610),
    "long": (610, 1040),
    "very_long": (1040, float("inf")),
}
BAND_TARGET_COUNT = {"short": 6, "medium": 14, "long": 14, "very_long": 10}

EARTH_RADIUS_MILES = 3958.8


def _haversine_miles(a, b):
    import math
    lat1, lon1 = a
    lat2, lon2 = b
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    h = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlambda / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(h)))


def _band_for(distance):
    for band, (lo, hi) in BAND_RANGES_STRAIGHT_LINE.items():
        if lo <= distance < hi:
            return band
    return "very_long"


def _select_routes():
    """Pick a stratified, corridor-diverse sample of (start, finish) pairs
    from HUB_CITIES, targeting BAND_TARGET_COUNT per band. Greedy: within each
    band, repeatedly take the pair whose two cities have been used least so
    far (break ties by distance), so no single hub dominates the sample."""
    names = list(HUB_CITIES)
    all_pairs = []
    for start, finish in itertools.combinations(names, 2):
        d = _haversine_miles(HUB_CITIES[start], HUB_CITIES[finish])
        all_pairs.append((start, finish, d, _band_for(d)))

    usage = {name: 0 for name in names}
    selected = []
    for band, target in BAND_TARGET_COUNT.items():
        pool = sorted((p for p in all_pairs if p[3] == band), key=lambda p: p[2])
        chosen_this_band = []
        remaining = list(pool)
        while remaining and len(chosen_this_band) < target:
            remaining.sort(key=lambda p: (usage[p[0]] + usage[p[1]], p[2]))
            pick = remaining.pop(0)
            chosen_this_band.append(pick)
            usage[pick[0]] += 1
            usage[pick[1]] += 1
        selected.extend(chosen_this_band)
    return selected


def _solve_and_render(solve, candidates, distance_miles, start_coord, finish_coord,
                      starting_range_miles=None, base_leg_miles=None):
    """Mirrors views._run_pipeline's solve + (maybe) second waypointed-route
    step, for one algorithm, returning the same response shape the live API
    uses (minus elapsed_ms/osrm_call_count, which aren't meaningful for a
    precomputed snapshot)."""
    # Both solve() functions already short-circuit internally when
    # distance_miles <= starting_range_miles, so no special-casing is needed
    # here -- same call shape either way.
    if starting_range_miles is None:
        starting_range_miles = settings.DEFAULT_RANGE_MILES
    plan = solve(candidates, distance_miles, starting_range_miles)
    estimated_total_fuel_cost = plan["total_fuel_cost"]

    route_coordinates = None
    last_leg_miles = distance_miles
    real_leg_miles = base_leg_miles or [distance_miles]
    if plan["feasible"] and plan["stops"]:
        waypoints = [start_coord] + [(s["lat"], s["lon"]) for s in plan["stops"]] + [finish_coord]
        final_route = routing.get_route_with_waypoints(waypoints)
        route_coordinates = final_route["coordinates"]
        real_leg_miles = final_route["leg_miles"]
        last_leg_miles = final_route["leg_miles"][-1]
        plan.update(stop_metrics.reprice_with_real_legs(
            plan["stops"], final_route["leg_miles"], starting_range_miles
        ))
        plan["total_detour_miles"] = final_route["distance_miles"] - distance_miles
        distance_miles = final_route["distance_miles"]

    if plan["feasible"]:
        fuel_left = max(0.0, settings.DEFAULT_RANGE_MILES - last_leg_miles if plan["stops"]
                        else starting_range_miles - distance_miles)
        top_up_gallons = max(0.0, settings.DEFAULT_RANGE_MILES - fuel_left) / settings.MILES_PER_GALLON
        top_up_cost = top_up_gallons * stop_metrics.destination_fuel_price(*finish_coord)
        total_with_top_up = plan["total_fuel_cost"] + top_up_cost
    else:
        fuel_left = top_up_gallons = top_up_cost = total_with_top_up = None

    return {
        "route_coordinates": route_coordinates,  # filled in by caller with the base route if None
        "fuel_stops": {
            "type": "FeatureCollection",
            "features": [_station_feature(s) for s in plan["stops"]],
        },
        "total_fuel_cost": round(plan["total_fuel_cost"], 2),
        "fuel_left_at_finish_miles": round(fuel_left, 2) if fuel_left is not None else None,
        "finish_top_up_gallons": round(top_up_gallons, 2) if top_up_gallons is not None else None,
        "finish_top_up_cost": round(top_up_cost, 2) if top_up_cost is not None else None,
        "total_cost_with_top_up": round(total_with_top_up, 2) if total_with_top_up is not None else None,
        "estimated_total_fuel_cost": round(estimated_total_fuel_cost, 2),
        "distance_miles": round(distance_miles, 1),
        "last_leg_miles": last_leg_miles,
        "fuel_warning": (
            stop_metrics.fuel_warning_for_legs(real_leg_miles, starting_range_miles)
            if plan["feasible"] else None
        ),
        "feasible": plan["feasible"],
        "infeasible_reason": plan["infeasible_reason"],
        "num_stops": plan["num_stops"],
        "avg_price_per_gallon": round(plan["avg_price_per_gallon"], 4),
        "total_detour_miles": round(plan["total_detour_miles"], 2),
    }


class Command(BaseCommand):
    help = "Build data/benchmark_routes.json: optimal-vs-baseline comparison over a stratified route sample."

    def handle(self, *args, **options):
        out_path = settings.BASE_DIR / "data" / "benchmark_routes.json"
        previous_entries = []
        if out_path.exists():
            with open(out_path, encoding="utf-8") as f:
                previous_entries = json.load(f)
        previous_by_trip = {
            (e["start"], e["finish"], float(e.get("starting_range_miles", 500))): e
            for e in previous_entries
        }
        routes = _select_routes()
        self.stdout.write(f"selected {len(routes)} routes across {len(BAND_TARGET_COUNT)} bands")

        geocoded = {}
        for name, approx in HUB_CITIES.items():
            try:
                geocoded[name] = geocoding.geocode(name)
            except UpstreamServiceError as exc:
                self.stdout.write(self.style.WARNING(f"geocode failed for {name}, using approx coords: {exc}"))
                geocoded[name] = approx
            time.sleep(0.2)

        stations = station_store.get_stations()
        entries = []
        for i, (start_name, finish_name, _approx_dist, _band_guess) in enumerate(routes, 1):
            start_coord = geocoded[start_name]
            finish_coord = geocoded[finish_name]
            try:
                route = routing.get_route(start_coord, finish_coord)
            except UpstreamServiceError as exc:
                self.stdout.write(self.style.WARNING(f"[{i}/{len(routes)}] route failed {start_name}->{finish_name}: {exc}"))
                continue
            time.sleep(0.2)

            distance_miles = route["distance_miles"]
            candidates = corridor.filter_candidates(route["coordinates"], stations, settings.CORRIDOR_WIDTH_MILES)

            try:
                optimal = _solve_and_render(fuel_graph.solve, candidates, distance_miles, start_coord, finish_coord,
                                            base_leg_miles=route["leg_miles"])
                baseline = _solve_and_render(baseline_graph.solve, candidates, distance_miles, start_coord, finish_coord,
                                             base_leg_miles=route["leg_miles"])
            except (UpstreamServiceError, RuntimeError):
                prior = previous_by_trip.get((start_name, finish_name, float(settings.DEFAULT_RANGE_MILES)))
                if prior is None:
                    raise
                prior = json.loads(json.dumps(prior))
                for side in (prior["optimal"], prior["baseline"]):
                    _add_destination_metrics(side, finish_coord, settings.DEFAULT_RANGE_MILES)
                entries.append(prior)
                self.stdout.write(self.style.WARNING(
                    f"[{i}/{len(routes)}] reused saved route legs for {start_name} -> {finish_name}; no cached waypoint response"
                ))
                continue
            if optimal["route_coordinates"] is None:
                optimal["route_coordinates"] = route["coordinates"]
            if baseline["route_coordinates"] is None:
                baseline["route_coordinates"] = route["coordinates"]

            for result in (optimal, baseline):
                result["route"] = {"type": "LineString", "coordinates": route_geometry.simplify_route(result.pop("route_coordinates"))}

            entries.append({
                "start": start_name,
                "finish": finish_name,
                "distance_miles": round(distance_miles, 1),
                "band": _road_band(distance_miles),
                "starting_range_miles": settings.DEFAULT_RANGE_MILES,
                "optimal": optimal,
                "baseline": baseline,
            })
            self.stdout.write(
                f"[{i}/{len(routes)}] {start_name} -> {finish_name}: "
                f"{distance_miles:.0f}mi, optimal ${optimal['total_fuel_cost']:.2f} "
                f"({optimal['num_stops']} stops) vs baseline ${baseline['total_fuel_cost']:.2f} "
                f"({baseline['num_stops']} stops)"
            )

        for band in ("short", "medium", "long", "very_long"):
            selected = [entry for entry in entries if entry["band"] == band][:3]
            for original in selected:
                start_coord, finish_coord = geocoded[original["start"]], geocoded[original["finish"]]
                route = routing.get_route(start_coord, finish_coord)
                candidates = corridor.filter_candidates(
                    route["coordinates"], stations, settings.CORRIDOR_WIDTH_MILES
                )
                for starting_range in (50.0, 150.0, 300.0):
                    try:
                        optimal = _solve_and_render(
                            fuel_graph.solve, candidates, route["distance_miles"], start_coord, finish_coord,
                            starting_range, route["leg_miles"],
                        )
                        baseline = _solve_and_render(
                            baseline_graph.solve, candidates, route["distance_miles"], start_coord, finish_coord,
                            starting_range, route["leg_miles"],
                        )
                    except (UpstreamServiceError, RuntimeError):
                        prior = previous_by_trip.get((original["start"], original["finish"], starting_range))
                        if prior is None:
                            raise
                        prior = json.loads(json.dumps(prior))
                        for side in (prior["optimal"], prior["baseline"]):
                            _add_destination_metrics(side, finish_coord, starting_range)
                        entries.append(prior)
                        continue
                    for result in (optimal, baseline):
                        if result["route_coordinates"] is None:
                            result["route_coordinates"] = route["coordinates"]
                        result["route"] = {
                            "type": "LineString",
                            "coordinates": route_geometry.simplify_route(result.pop("route_coordinates")),
                        }
                    entries.append({
                        **original, "starting_range_miles": starting_range,
                        "optimal": optimal, "baseline": baseline,
                    })

        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(entries, f, indent=1)
        self.stdout.write(self.style.SUCCESS(f"wrote {len(entries)} routes to {out_path}"))
        self._print_partial_summary(entries)

    def _print_partial_summary(self, entries):
        for band in ("short", "medium", "long", "very_long"):
            for starting_range in (50, 150, 300):
                group = [e for e in entries if e["band"] == band and e["starting_range_miles"] == starting_range]
                values = [
                    (e["baseline"]["total_fuel_cost"] - e["optimal"]["total_fuel_cost"])
                    / e["baseline"]["total_fuel_cost"] * 100
                    for e in group if e["optimal"]["feasible"] and e["baseline"]["feasible"]
                    and e["baseline"]["total_fuel_cost"] > 0
                ]
                mean = sum(values) / len(values) if values else 0.0
                inf_opt = sum(not e["optimal"]["feasible"] for e in group)
                inf_base = sum(not e["baseline"]["feasible"] for e in group)
                self.stdout.write(
                    f"{band}@{starting_range}: n={len(values)}, mean_saved={mean:.2f}%, "
                    f"infeasible_optimal={inf_opt}, infeasible_baseline={inf_base}"
                )


def _road_band(distance_miles):
    """The spec's actual band thresholds, applied to the real OSRM distance
    (not the straight-line estimate used only to pick the sample)."""
    if distance_miles < 300:
        return "short"
    if distance_miles < 700:
        return "medium"
    if distance_miles < 1200:
        return "long"
    return "very_long"


def _add_destination_metrics(side, finish_coord, starting_range_miles):
    if side["feasible"]:
        fuel_left = max(
            0.0,
            settings.DEFAULT_RANGE_MILES - side["last_leg_miles"] if side["num_stops"]
            else starting_range_miles - side["distance_miles"],
        )
        gallons = max(0.0, settings.DEFAULT_RANGE_MILES - fuel_left) / settings.MILES_PER_GALLON
        cost = gallons * stop_metrics.destination_fuel_price(*finish_coord)
        total = side["total_fuel_cost"] + cost
    else:
        fuel_left = gallons = cost = total = None
    side.update({
        "fuel_left_at_finish_miles": round(fuel_left, 2) if fuel_left is not None else None,
        "finish_top_up_gallons": round(gallons, 2) if gallons is not None else None,
        "finish_top_up_cost": round(cost, 2) if cost is not None else None,
        "total_cost_with_top_up": round(total, 2) if total is not None else None,
    })
