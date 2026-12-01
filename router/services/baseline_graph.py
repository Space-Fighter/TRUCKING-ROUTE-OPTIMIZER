"""Simulates how a real long-haul driver fuels up, as the comparison baseline
for fuel_graph.py's cost-optimal Dijkstra solver.

The model: a driver who doesn't plan fuel stops ahead of time against price.
They keep driving until the tank gets low, then grab whatever station is
immediately ahead — not the cheapest one reachable, just the nearest one once
they've decided they need gas. This is the thing the optimal algorithm is
actually being measured against, so it has to be a fair, defensible model of
real behavior, not a strawman.

## Why a 25%-remaining trigger

Multiple independent sources (FreightWaves reporting on professional drivers,
fleet fuel-policy guides, trucker-forum consensus) converge on "don't run below
about a quarter tank" as the most commonly cited real-world floor for
long-haul driving — more specific and more repeated across sources than the
alternative (a fleet-wide stat on half-tank refueling that isn't long-haul
specific). It's expressed here as a fraction of the vehicle's own range
constant, not a hardcoded mileage, so it tracks DEFAULT_RANGE_MILES if that
ever changes: `REFUEL_THRESHOLD_FRACTION * DEFAULT_RANGE_MILES` = 125mi at
this project's 500mi range.

The trigger isn't "stop at the nearest station overall" (that would mean
stopping every few miles at the very next truck stop, which isn't how anyone
actually drives) — it's "don't even start looking until you've burned through
to 25% remaining, then take the first reachable station after that point."
Concretely: on a full 500mi tank, drive the first 375mi without a glance at
the fuel gauge, then take whichever reachable station comes next.

## Why the same detour-inclusive hop distance as fuel_graph.py

A real driver doesn't calculate a station's perpendicular offset from the
interstate before picking it — that's not what this models. It's here so the
comparison is fair: this solver reuses the exact same candidate list,
reachability rule, full-top-off assumption, and pricing-at-destination rule as
fuel_graph.py, and differs from it in exactly one place — nearest vs. cheapest.
Any cost gap the benchmark reports is then attributable to that one decision
rule, not to the baseline having access to worse (or better) underlying data.
"""
from django.conf import settings

from router.services import stop_metrics

REFUEL_THRESHOLD_FRACTION = 0.25


def _hop_miles(from_distance_miles, candidate):
    """Distance actually driven to reach `candidate` from a point `from_distance_miles`
    into the trip, including its one-way detour off the route corridor — the
    same detour-inclusive distance fuel_graph.py uses for every reachability
    and cost calculation."""
    return (candidate["distance_into_trip_miles"] - from_distance_miles) + candidate["distance_from_route_miles"]


def _nearest_past_trigger(current_distance_miles, current_max_range, candidates, before_first_stop=False):
    """Among stations reachable from the current position (hop <= current_max_range),
    find the one with the smallest hop that is still >= the trigger distance
    (current_max_range - 25% of DEFAULT_RANGE_MILES) — the first station the
    driver would pass after deciding they need gas. Stations reachable but
    closer than the trigger are deliberately ignored: the driver wasn't low on
    fuel yet when they drove past them. Returns (candidate, hop_miles) or
    (None, None) if nothing qualifies.
    """
    trigger_hop = current_max_range - REFUEL_THRESHOLD_FRACTION * settings.DEFAULT_RANGE_MILES
    usable_range = (
        stop_metrics.usable_start_range(current_max_range)
        if before_first_stop else current_max_range - settings.FUEL_RESERVE_MILES
    )
    best, best_hop = None, None
    for c in candidates:
        already_passed = (
            c["distance_into_trip_miles"] < current_distance_miles
            if before_first_stop else c["distance_into_trip_miles"] <= current_distance_miles
        )
        if already_passed:
            continue  # already behind us
        hop = _hop_miles(current_distance_miles, c)
        if hop > usable_range:
            continue  # not reachable on the current tank at all
        if hop < trigger_hop:
            continue  # reachable, but the driver isn't looking yet
        if best is None or hop < best_hop:
            best, best_hop = c, hop
    return best, best_hop


def solve(candidates, total_distance_miles, starting_range_miles):
    """Same signature, return shape, and extra metrics as fuel_graph.solve:
    feasible, stops, total_fuel_cost, infeasible_reason, num_stops,
    avg_price_per_gallon, total_detour_miles.
    """
    start_limit = stop_metrics.usable_start_range(starting_range_miles)
    if total_distance_miles <= start_limit:
        return {"feasible": True, "stops": [], "total_fuel_cost": 0.0, "infeasible_reason": None,
                **stop_metrics.EMPTY}

    sorted_candidates = sorted(candidates, key=lambda c: c["distance_into_trip_miles"])

    current_distance = 0.0
    current_max_range = starting_range_miles
    stops = []

    while True:
        remaining_to_finish = total_distance_miles - current_distance
        usable_range = start_limit if not stops else current_max_range - settings.FUEL_RESERVE_MILES
        if remaining_to_finish <= usable_range:
            break  # can coast to the finish on what's left in the tank -- done

        station, hop = _nearest_past_trigger(
            current_distance, current_max_range, sorted_candidates, before_first_stop=not stops
        )
        if station is None:
            if not stops and not any(
                _hop_miles(0.0, c) <= start_limit for c in sorted_candidates
            ):
                reason = stop_metrics.starting_fuel_infeasible_reason(
                    candidates, starting_range_miles, settings.FUEL_RESERVE_MILES
                )
            else:
                ahead = [c for c in sorted_candidates if c["distance_into_trip_miles"] > current_distance]
                next_candidate = min(ahead, key=lambda c: c["distance_into_trip_miles"], default=None)
                trigger_hop = current_max_range - REFUEL_THRESHOLD_FRACTION * settings.DEFAULT_RANGE_MILES
                if next_candidate is None:
                    detail = "there is no later station in the route corridor"
                else:
                    next_hop = _hop_miles(current_distance, next_candidate)
                    if next_hop <= current_max_range - settings.FUEL_RESERVE_MILES and next_hop < trigger_hop:
                        detail = (
                            f"the next station is at mile {next_candidate['distance_into_trip_miles']:.1f} "
                            f"({next_hop:.1f}mi away), before the {trigger_hop:.1f}mi trigger"
                        )
                    else:
                        usable_range = current_max_range - settings.FUEL_RESERVE_MILES
                        detail = (
                            f"the next station is at mile {next_candidate['distance_into_trip_miles']:.1f} "
                            f"({next_hop:.1f}mi away), beyond the {usable_range:.1f}mi usable range"
                        )
                reason = (
                    f"baseline driver found no reachable station past the 25%-remaining "
                    f"trigger point at mile {current_distance:.1f}; {detail}"
                )
            return {
                "feasible": False,
                "stops": [],
                "total_fuel_cost": 0.0,
                "infeasible_reason": reason,
                **stop_metrics.EMPTY,
            }

        gallons = hop / settings.MILES_PER_GALLON
        if not stops:
            gallons += max(0.0, settings.DEFAULT_RANGE_MILES - starting_range_miles) / settings.MILES_PER_GALLON
        stop = dict(station)
        stop["gallons_purchased"] = gallons
        stop["cost"] = gallons * station["price_per_gallon"]
        stops.append(stop)

        current_distance = station["distance_into_trip_miles"]
        current_max_range = settings.DEFAULT_RANGE_MILES  # topped off to full at every real stop

    total_cost = sum(s["cost"] for s in stops)
    return {"feasible": True, "stops": stops, "total_fuel_cost": total_cost, "infeasible_reason": None,
            **stop_metrics.compute(stops)}
