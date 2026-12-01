"""Build the forward-reachability cost graph over candidate stations and solve
it with Dijkstra for the cheapest sequence of fuel stops.

Nodes: start (distance 0, free), every corridor candidate (sorted by
distance_into_trip_miles), finish (distance = total route distance). A directed
edge i -> j exists iff j is reachable from i on one tank: j.distance - i.distance
<= range(i), where range(start) = starting_range_miles and range(any station) =
DEFAULT_RANGE_MILES (full top-off assumed at every stop, per spec).

Pricing (this is the part that's easy to get backwards): "always top off to
full" means the gallons bought AT a stop equal however far you drove to REACH
it (since the previous fill-up), and are priced at THAT stop, not at wherever
you started the leg. So edge (A -> B) costs `hop_miles/mpg * B.price_per_gallon`
— charged at the destination, not the origin — except B == finish, which costs
nothing (you don't buy fuel at your destination).

`hop_miles` includes the detour off the route corridor to actually reach a
station: a station projecting to nearly the same point on the route as another
but sitting much further off it (`distance_from_route_miles`, from
corridor.py) costs more range and more fuel to reach than its price tag alone
would suggest, so that detour distance is added once, charged to that station.
No detour is charged arriving at the finish (you don't leave the route to
reach your destination).
"""
import heapq
import math
from dataclasses import dataclass, field

from django.conf import settings

from router.services import stop_metrics


@dataclass
class _Node:
    distance_miles: float
    kind: str  # "start" | "station" | "finish"
    price_per_gallon: float | None = None
    station: dict = field(default=None)


def _build_nodes(candidates, total_distance_miles):
    nodes = [_Node(distance_miles=0.0, kind="start")]
    for c in sorted(candidates, key=lambda c: c["distance_into_trip_miles"]):
        nodes.append(_Node(distance_miles=c["distance_into_trip_miles"], kind="station",
                            price_per_gallon=c["price_per_gallon"], station=c))
    nodes.append(_Node(distance_miles=total_distance_miles, kind="finish"))
    return nodes


def _range_for(node, starting_range_miles):
    return starting_range_miles if node.kind == "start" else settings.DEFAULT_RANGE_MILES


def _hop_miles(a, b):
    """Distance actually driven from a to b, including the one-way detour off
    the route corridor to reach station b. No detour charged into the finish."""
    base = b.distance_miles - a.distance_miles
    if b.kind == "station":
        return base + b.station["distance_from_route_miles"]
    return base


def _edge_cost(a, b, starting_range_miles=None):
    """Cost of the fuel bought AT b to cover the a->b leg (detour included).
    Free if b is the finish (no purchase at the destination)."""
    if b.kind == "finish":
        return 0.0
    gallons = _hop_miles(a, b) / settings.MILES_PER_GALLON
    if a.kind == "start":
        gallons += max(0.0, settings.DEFAULT_RANGE_MILES - starting_range_miles) / settings.MILES_PER_GALLON
    return gallons * b.price_per_gallon


def _build_edges(nodes, starting_range_miles):
    """adjacency[i] = list of (j, cost)."""
    adjacency = [[] for _ in nodes]
    for i, a in enumerate(nodes):
        reach = (
            stop_metrics.usable_start_range(starting_range_miles)
            if a.kind == "start"
            else settings.DEFAULT_RANGE_MILES - settings.FUEL_RESERVE_MILES
        )
        for j in range(i + 1, len(nodes)):
            b = nodes[j]
            if _hop_miles(a, b) <= reach:
                adjacency[i].append((j, _edge_cost(a, b, starting_range_miles)))
    return adjacency


def _dijkstra(adjacency, start_idx, finish_idx):
    n = len(adjacency)
    dist = [math.inf] * n
    prev = [None] * n
    dist[start_idx] = 0.0
    pq = [(0.0, start_idx)]
    visited = [False] * n
    while pq:
        d, u = heapq.heappop(pq)
        if visited[u]:
            continue
        visited[u] = True
        if u == finish_idx:
            break
        for v, cost in adjacency[u]:
            nd = d + cost
            if nd < dist[v]:
                dist[v] = nd
                prev[v] = u
                heapq.heappush(pq, (nd, v))
    if dist[finish_idx] == math.inf:
        return None, None
    path = []
    cur = finish_idx
    while cur is not None:
        path.append(cur)
        cur = prev[cur]
    path.reverse()
    return dist[finish_idx], path


def _find_gap(nodes, starting_range_miles):
    """Reachability from `start` is a monotonic prefix in distance order (see
    .plans/fuel-router-spec.md), so the first stall point IS the blocking gap."""
    last_reachable_dist = 0.0
    start_range = stop_metrics.usable_start_range(starting_range_miles)
    last_reachable_range = starting_range_miles
    first_hop = True
    for node in nodes[1:]:
        hop = node.distance_miles - last_reachable_dist
        if node.kind == "station":
            hop += node.station["distance_from_route_miles"]
        usable_range = start_range if first_hop else last_reachable_range - settings.FUEL_RESERVE_MILES
        if hop <= usable_range:
            last_reachable_dist = node.distance_miles
            last_reachable_range = settings.DEFAULT_RANGE_MILES
            first_hop = False
        else:
            return last_reachable_dist, node.distance_miles
    # Should not happen if Dijkstra already found no path, but keep a safe default.
    return last_reachable_dist, nodes[-1].distance_miles


def solve(candidates, total_distance_miles, starting_range_miles):
    """Returns a dict: feasible, stops (list of station dicts with
    gallons_purchased + cost added, in visiting order), total_fuel_cost,
    infeasible_reason, plus num_stops/avg_price_per_gallon/total_detour_miles
    (see stop_metrics.py).
    """
    start_limit = stop_metrics.usable_start_range(starting_range_miles)
    if total_distance_miles <= start_limit:
        return {"feasible": True, "stops": [], "total_fuel_cost": 0.0, "infeasible_reason": None,
                **stop_metrics.EMPTY}

    nodes = _build_nodes(candidates, total_distance_miles)
    adjacency = _build_edges(nodes, starting_range_miles)
    finish_idx = len(nodes) - 1

    total_cost, path = _dijkstra(adjacency, 0, finish_idx)
    if path is None:
        if not any(_hop_miles(nodes[0], node) <= start_limit for node in nodes[1:-1]):
            reason = stop_metrics.starting_fuel_infeasible_reason(
                candidates, starting_range_miles, settings.FUEL_RESERVE_MILES
            )
        else:
            gap_start, gap_end = _find_gap(nodes, starting_range_miles)
            reason = (
                f"no station within the corridor connects mile {gap_start:.1f} "
                f"to mile {gap_end:.1f} (gap of {gap_end - gap_start:.1f}mi exceeds range)"
            )
        return {
            "feasible": False,
            "stops": [],
            "total_fuel_cost": 0.0,
            "infeasible_reason": reason,
            **stop_metrics.EMPTY,
        }

    stops = []
    for idx_a, idx_b in zip(path, path[1:]):
        a, b = nodes[idx_a], nodes[idx_b]
        if b.kind != "station":
            continue
        gallons = _hop_miles(a, b) / settings.MILES_PER_GALLON
        if a.kind == "start":
            gallons += max(0.0, settings.DEFAULT_RANGE_MILES - starting_range_miles) / settings.MILES_PER_GALLON
        stop = dict(b.station)
        stop["gallons_purchased"] = gallons
        stop["cost"] = gallons * b.price_per_gallon
        stops.append(stop)

    return {"feasible": True, "stops": stops, "total_fuel_cost": total_cost, "infeasible_reason": None,
            **stop_metrics.compute(stops)}
