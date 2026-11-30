from django.conf import settings
from rest_framework.decorators import api_view
from rest_framework.response import Response
from rest_framework.views import APIView

from router.exceptions import UpstreamServiceError
from router.serializers import RouteRequestSerializer
from router.services import corridor, fuel_graph, geocoding, routing, station_store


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
        "usage": "POST /api/route/ with {\"start\": \"City, ST\", \"finish\": \"City, ST\", \"starting_range_miles\": 500}",
    })


class RouteView(APIView):
    """POST /api/route/ — {start, finish, starting_range_miles?}"""

    def post(self, request):
        serializer = RouteRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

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
        starting_range_miles = data["starting_range_miles"]

        if distance_miles <= starting_range_miles:
            plan = {"feasible": True, "stops": [], "total_fuel_cost": 0.0, "infeasible_reason": None}
        else:
            candidates = corridor.filter_candidates(
                route["coordinates"], station_store.get_stations(), settings.CORRIDOR_WIDTH_MILES
            )
            plan = fuel_graph.solve(candidates, distance_miles, starting_range_miles)

        final_route_coordinates = route["coordinates"]
        if plan["feasible"] and plan["stops"]:
            waypoints = [start_coord] + [(s["lat"], s["lon"]) for s in plan["stops"]] + [finish_coord]
            try:
                final_route = routing.get_route_with_waypoints(waypoints)
            except UpstreamServiceError as exc:
                return Response({"detail": str(exc)}, status=502)
            final_route_coordinates = final_route["coordinates"]

        return Response({
            "distance_miles": round(distance_miles, 1),
            "route": {"type": "LineString", "coordinates": final_route_coordinates},
            "fuel_stops": {
                "type": "FeatureCollection",
                "features": [_station_feature(s) for s in plan["stops"]],
            },
            "total_fuel_cost": round(plan["total_fuel_cost"], 2),
            "feasible": plan["feasible"],
            "infeasible_reason": plan["infeasible_reason"],
        })
