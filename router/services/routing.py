"""Thin OSRM client: coordinates -> one route (geometry + distance)."""
import requests
from django.conf import settings

from router.exceptions import RoutingError
from router.services.dev_cache import cached

METERS_PER_MILE = 1609.344


def _request_route(coords: list[tuple[float, float]]) -> dict:
    """coords: [(lat, lon), ...], at least 2 points, in visiting order. Returns
    {"coordinates": [[lon, lat], ...], "distance_miles": float,
    "leg_miles": [float, ...]}. Raises
    RoutingError. One HTTP request regardless of how many coords are passed —
    OSRM takes a semicolon-separated waypoint list on a single route call."""
    path = ";".join(f"{lon},{lat}" for lat, lon in coords)
    url = f"{settings.OSRM_BASE_URL}/route/v1/driving/{path}"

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
        leg_miles = [leg["distance"] / METERS_PER_MILE for leg in route["legs"]]
    except (KeyError, TypeError) as exc:
        raise RoutingError("malformed OSRM route response") from exc

    if len(coordinates) < 2:
        raise RoutingError("OSRM route geometry has fewer than 2 points")

    return {"coordinates": coordinates, "distance_miles": distance_miles, "leg_miles": leg_miles}


def _route_cache_key(start, finish):
    return f"{start[0]:.5f},{start[1]:.5f}->{finish[0]:.5f},{finish[1]:.5f}"


@cached(key_fn=_route_cache_key, required_keys=("leg_miles",))
def get_route(start: tuple[float, float], finish: tuple[float, float]) -> dict:
    """start/finish are (lat, lon). The 2-waypoint case of
    get_route_with_waypoints, kept as its own cached entry point since it's the
    common/first call every request makes."""
    return _request_route([start, finish])


def _waypoints_cache_key(coords):
    return "->".join(f"{lat:.5f},{lon:.5f}" for lat, lon in coords)


@cached(key_fn=_waypoints_cache_key, required_keys=("leg_miles",))
def get_route_with_waypoints(coords: list[tuple[float, float]]) -> dict:
    """coords: [start, stop1, stop2, ..., finish], each (lat, lon), in visiting
    order. Still a single OSRM request no matter how many stops are included."""
    if len(coords) < 2:
        raise RoutingError("get_route_with_waypoints needs at least start and finish")
    return _request_route(coords)
