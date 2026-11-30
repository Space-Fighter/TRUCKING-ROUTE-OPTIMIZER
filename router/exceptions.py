class UpstreamServiceError(Exception):
    """Nominatim or OSRM failed, timed out, or returned something unusable."""


class GeocodingError(UpstreamServiceError):
    pass


class RoutingError(UpstreamServiceError):
    pass
