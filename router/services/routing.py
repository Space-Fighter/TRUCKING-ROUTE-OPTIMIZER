"""Thin OSRM client: two coordinates -> one route (geometry + distance)."""
import requests
from django.conf import settings

from router.exceptions import RoutingError
from router.services.dev_cache import cached

METERS_PER_MILE = 1609.344


def _route_cache_key(start, finish):
    return f"{start[0]:.5f},{start[1]:.5f}->{finish[0]:.5f},{finish[1]:.5f}"


@cached(key_fn=_route_cache_key)
def get_route(start: tuple[float, float], finish: tuple[float, float]) -> dict:
    """start/finish are (lat, lon). Returns {"coordinates": [[lon, lat], ...],
    "distance_miles": float}. Raises RoutingError."""
    start_lon, start_lat = start[1], start[0]
    finish_lon, finish_lat = finish[1], finish[0]
    url = f"{settings.OSRM_BASE_URL}/route/v1/driving/{start_lon},{start_lat};{finish_lon},{finish_lat}"

    try:
        resp = requests.get(
            url,
            params={"overview": "full", "geometries": "geojson"},
            timeout=settings.EXTERNAL_HTTP_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
    except requests.RequestException as exc:
        raise RoutingError(f"OSRM request failed: {exc}") from exc

    data = resp.json()
    if data.get("code") != "Ok" or not data.get("routes"):
        raise RoutingError(f"OSRM returned no route: {data.get('code')}")

    route = data["routes"][0]
    try:
        coordinates = route["geometry"]["coordinates"]
        distance_miles = route["distance"] / METERS_PER_MILE
    except (KeyError, TypeError) as exc:
        raise RoutingError("malformed OSRM route response") from exc

    if len(coordinates) < 2:
        raise RoutingError("OSRM route geometry has fewer than 2 points")

    return {"coordinates": coordinates, "distance_miles": distance_miles}
