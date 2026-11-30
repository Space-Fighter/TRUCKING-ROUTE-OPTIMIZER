"""Thin Nominatim client: free-text place name -> (lat, lon)."""
import requests
from django.conf import settings

from router.exceptions import GeocodingError
from router.services.dev_cache import cached

_USER_AGENT = "spotter-ai-fuel-router-assessment/1.0 (take-home project)"


@cached(key_fn=lambda place: place.strip().lower())
def geocode(place: str) -> tuple[float, float]:
    """Resolve a free-text place name to (lat, lon). Raises GeocodingError."""
    try:
        resp = requests.get(
            f"{settings.NOMINATIM_BASE_URL}/search",
            params={"q": place, "format": "json", "limit": 1, "countrycodes": "us"},
            headers={"User-Agent": _USER_AGENT},
            timeout=settings.EXTERNAL_HTTP_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
    except requests.RequestException as exc:
        raise GeocodingError(f"geocoding '{place}' failed: {exc}") from exc

    results = resp.json()
    if not results:
        raise GeocodingError(f"no geocoding result for '{place}'")

    try:
        lat = float(results[0]["lat"])
        lon = float(results[0]["lon"])
    except (KeyError, TypeError, ValueError) as exc:
        raise GeocodingError(f"malformed geocoding response for '{place}'") from exc

    return lat, lon
