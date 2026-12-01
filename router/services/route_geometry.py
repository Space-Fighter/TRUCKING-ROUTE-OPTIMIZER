"""Small pure-Python route geometry simplifier for static benchmark output."""
import math


def simplify_route(coordinates, tolerance_miles=0.05):
    """Ramer-Douglas-Peucker simplification preserving GeoJSON [lon, lat] pairs."""
    if len(coordinates) <= 2:
        return coordinates
    mean_lat = math.radians(sum(point[1] for point in coordinates) / len(coordinates))
    sx, sy = 69.172 * math.cos(mean_lat), 69.0
    points = [(p[0] * sx, p[1] * sy) for p in coordinates]

    def distance(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        if dx == 0 and dy == 0:
            return math.hypot(p[0] - a[0], p[1] - a[1])
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
        return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)

    keep, stack = {0, len(points) - 1}, [(0, len(points) - 1)]
    while stack:
        first, last = stack.pop()
        furthest = max(((distance(points[i], points[first], points[last]), i) for i in range(first + 1, last)), default=(0, None))
        if furthest[0] > tolerance_miles:
            keep.add(furthest[1])
            stack.extend(((first, furthest[1]), (furthest[1], last)))
    return [coordinates[i] for i in sorted(keep)]
