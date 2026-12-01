import time

from django.conf import settings
from django.http import FileResponse, Http404
from rest_framework.decorators import api_view
from rest_framework.response import Response
from rest_framework.views import APIView

from router.exceptions import UpstreamServiceError
from router.serializers import RouteRequestSerializer, TripRequestSerializer
from router.services import baseline_graph, corridor, fuel_graph, geocoding, routing, station_store, stop_metrics
from router.services.trip_chaining import run_chained_trip


def _in_us_bbox(lat, lon):
    lat_min, lat_max, lon_min, lon_max = settings.US_BBOX
    return lat_min <= lat <= lat_max and lon_min <= lon <= lon_max


def _station_feature(stop):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [stop["lon"], stop["lat"]]},
        "properties": {
            "name": stop["name"],
            "city": stop["city"],
            "state": stop["state"],
            "price_per_gallon": stop["price_per_gallon"],
            "distance_into_trip_miles": round(stop["distance_into_trip_miles"], 1),
            "gallons_purchased": round(stop["gallons_purchased"], 2),
            "cost": round(stop["cost"], 2),
        },
    }


@api_view(["GET"])
def index(request):
    return Response({
        "status": "ok",
        "usage": "POST /api/route/ (or /api/route/baseline/) with "
                 "{\"start\": \"City, ST\", \"finish\": \"City, ST\", \"starting_range_miles\": 500}",
    })


def benchmark_routes(request):
    """GET /data/benchmark_routes.json — the committed, precomputed
    optimal-vs-baseline benchmark sample (see build_benchmark_routes), served
    as a static file for the frontend's Tests/Performance tabs to fetch
    directly. Not under /api/ since it isn't a computed API response."""
    path = settings.BASE_DIR / "data" / "benchmark_routes.json"
    if not path.exists():
        raise Http404("benchmark_routes.json has not been generated yet")
    return FileResponse(open(path, "rb"), content_type="application/json")


def benchmark_round_trips(request):
    """Serve the chained benchmark snapshot used by the frontend dashboard."""
    path = settings.BASE_DIR / "data" / "benchmark_round_trips.json"
    if not path.exists():
        raise Http404("benchmark_round_trips.json has not been generated yet")
    return FileResponse(open(path, "rb"), content_type="application/json")


def _run_pipeline(data, solve):
    """The full per-request pipeline, parameterized by which solver to run
    (fuel_graph.solve or baseline_graph.solve). Each call does its own
    independent geocode -> route -> corridor-filter -> solve -> (maybe)
    second waypointed route -- no state or cache is shared between the two
    endpoints beyond the dev-only on-disk cache both already use for
    identical (start, finish) pairs, which doesn't care which solver asked.

    Returns either a Response to return as-is (an error) or a dict with the
    success payload (caller adds nothing further).
    """
    started = time.perf_counter()

    try:
        start_coord = geocoding.geocode(data["start"])
        finish_coord = geocoding.geocode(data["finish"])
    except UpstreamServiceError as exc:
        return Response({"detail": str(exc)}, status=502)

    if not _in_us_bbox(*start_coord):
        return Response({"detail": f"'{data['start']}' is outside the continental USA"}, status=400)
    if not _in_us_bbox(*finish_coord):
        return Response({"detail": f"'{data['finish']}' is outside the continental USA"}, status=400)

    try:
        route = routing.get_route(start_coord, finish_coord)
    except UpstreamServiceError as exc:
        return Response({"detail": str(exc)}, status=502)

    distance_miles = route["distance_miles"]
    fuel_warning = None
    estimated_total_fuel_cost = None
    starting_range_miles = data["starting_range_miles"]
    osrm_call_count = 1

    if distance_miles <= stop_metrics.usable_start_range(starting_range_miles):
        plan = {"feasible": True, "stops": [], "total_fuel_cost": 0.0, "infeasible_reason": None,
                **stop_metrics.EMPTY}
    else:
        candidates = corridor.filter_candidates(
            route["coordinates"], station_store.get_stations(), settings.CORRIDOR_WIDTH_MILES
        )
        plan = solve(candidates, distance_miles, starting_range_miles)

    final_route_coordinates = route["coordinates"]
    finish_leg_miles = route["leg_miles"][-1]
    if plan["feasible"] and plan["stops"]:
        waypoints = [start_coord] + [(s["lat"], s["lon"]) for s in plan["stops"]] + [finish_coord]
        try:
            final_route = routing.get_route_with_waypoints(waypoints)
        except UpstreamServiceError as exc:
            return Response({"detail": str(exc)}, status=502)
        final_route_coordinates = final_route["coordinates"]
        finish_leg_miles = final_route["leg_miles"][-1]
        fuel_warning = stop_metrics.fuel_warning_for_legs(
            final_route["leg_miles"], starting_range_miles
        )
        estimated_total_fuel_cost = plan["total_fuel_cost"]
        repriced = stop_metrics.reprice_with_real_legs(
            plan["stops"], final_route["leg_miles"], starting_range_miles
        )
        plan.update(repriced)
        plan["total_detour_miles"] = final_route["distance_miles"] - distance_miles
        distance_miles = final_route["distance_miles"]
        osrm_call_count = 2
    if plan["feasible"] and not plan["stops"]:
        fuel_warning = stop_metrics.fuel_warning_for_legs(route["leg_miles"], starting_range_miles)
    if estimated_total_fuel_cost is None:
        estimated_total_fuel_cost = plan["total_fuel_cost"]

    if plan["feasible"]:
        fuel_left_at_finish_miles = max(
            0.0,
            settings.DEFAULT_RANGE_MILES - finish_leg_miles if plan["stops"]
            else starting_range_miles - distance_miles,
        )
        finish_top_up_gallons = max(0.0, settings.DEFAULT_RANGE_MILES - fuel_left_at_finish_miles) / settings.MILES_PER_GALLON
        finish_top_up_cost = finish_top_up_gallons * stop_metrics.destination_fuel_price(*finish_coord)
        total_cost_with_top_up = plan["total_fuel_cost"] + finish_top_up_cost
    else:
        fuel_left_at_finish_miles = finish_top_up_gallons = finish_top_up_cost = total_cost_with_top_up = None

    elapsed_ms = (time.perf_counter() - started) * 1000

    return Response({
        "distance_miles": round(distance_miles, 1),
        "route": {"type": "LineString", "coordinates": final_route_coordinates},
        "fuel_stops": {
            "type": "FeatureCollection",
            "features": [_station_feature(s) for s in plan["stops"]],
        },
        "total_fuel_cost": round(plan["total_fuel_cost"], 2),
        "fuel_left_at_finish_miles": round(fuel_left_at_finish_miles, 2) if fuel_left_at_finish_miles is not None else None,
        "finish_top_up_gallons": round(finish_top_up_gallons, 2) if finish_top_up_gallons is not None else None,
        "finish_top_up_cost": round(finish_top_up_cost, 2) if finish_top_up_cost is not None else None,
        "total_cost_with_top_up": round(total_cost_with_top_up, 2) if total_cost_with_top_up is not None else None,
        "estimated_total_fuel_cost": round(estimated_total_fuel_cost, 2),
        "feasible": plan["feasible"],
        "infeasible_reason": plan["infeasible_reason"],
        "fuel_warning": fuel_warning,
        "num_stops": plan["num_stops"],
        "avg_price_per_gallon": round(plan["avg_price_per_gallon"], 4),
        "total_detour_miles": round(plan["total_detour_miles"], 2),
        "elapsed_ms": round(elapsed_ms, 1),
        "osrm_call_count": osrm_call_count,
    })


class RouteView(APIView):
    """POST /api/route/ — {start, finish, starting_range_miles?}. Cost-optimal
    (Dijkstra) fuel-stop plan."""

    def post(self, request):
        serializer = RouteRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return _run_pipeline(serializer.validated_data, fuel_graph.solve)


class BaselineRouteView(APIView):
    """POST /api/route/baseline/ — same request shape as RouteView, but
    simulates a real driver's nearest-reachable-past-25%-trigger fuel stops
    instead of the cost-optimal plan. See baseline_graph.py."""

    def post(self, request):
        serializer = RouteRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return _run_pipeline(serializer.validated_data, baseline_graph.solve)


class _TripView(APIView):
    solver = staticmethod(fuel_graph.solve)

    def post(self, request):
        serializer = TripRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        cities = serializer.validated_data["cities"]
        started = time.perf_counter()
        coords = {}
        try:
            for city in dict.fromkeys(cities):
                coords[city] = geocoding.geocode(city)
                if not _in_us_bbox(*coords[city]):
                    return Response({"detail": f"'{city}' is outside the continental USA"}, status=400)
            side, distance = run_chained_trip(
                cities, coords, serializer.validated_data["starting_range_miles"], self.solver
            )
        except UpstreamServiceError as exc:
            return Response({"detail": str(exc)}, status=502)
        routes = side.pop("_routes")
        call_count = side.pop("_osrm_call_count")
        side.pop("_range_left")
        payload = {
            **side, "cities": cities, "total_distance_miles": distance,
            "routes": routes, "elapsed_ms": round((time.perf_counter() - started) * 1000, 1),
            "osrm_call_count": call_count,
        }
        return Response(payload)


class TripView(_TripView):
    """POST /api/trip/ — run a chained trip with the optimal solver."""


class BaselineTripView(_TripView):
    """POST /api/trip/baseline/ — run a chained trip with the baseline solver."""
    solver = staticmethod(baseline_graph.solve)
