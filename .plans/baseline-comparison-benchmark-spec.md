# Baseline-comparison benchmark — spec

## Purpose

Part of the graded submission, not just a demo prop. Ships evidence that the optimal (Dijkstra) fuel-stop algorithm actually beats what a real trucking company driver does today, computed over a real sample of US routes, with the comparison itself held to the same engineering standard as the core algorithm.

## 1. The baseline algorithm — what it simulates

Models a driver who tops off once their tank gets low and grabs whatever's nearby, instead of planning ahead for price. Grounded in actual research, not invented:

- **Refuel trigger: 25% of tank remaining.** Multiple independent sources (FreightWaves reporting on professional drivers, fleet fuel-policy guides, trucker-forum consensus) converge on "don't run below about a quarter tank" as the most commonly cited real-world floor — more specific and more repeated across sources than the alternative (a Geotab fleet-wide stat on half-tank refueling, which isn't long-haul-specific). Scaled to this project's own constants rather than hardcoded: `REFUEL_THRESHOLD_FRACTION = 0.25`, trigger distance = `REFUEL_THRESHOLD_FRACTION * DEFAULT_RANGE_MILES` (125mi at our 500mi/50-gallon-equivalent range). Starts the same way the optimal model does — no purchase until the first real stop, using `starting_range_miles` for the first leg same as today.
- **Station selection at each trigger point: nearest reachable station, by the same detour-inclusive hop distance already used everywhere else** (`_hop_miles`-equivalent: on-route distance + the destination's `distance_from_route_miles`), **not** the raw on-route position. This is a deliberate engineering choice, not something the research speaks to (a real driver obviously doesn't calculate detour distance) — it's made so the baseline and the optimal algorithm start from the exact same candidate data and reachability rules, and differ in exactly one place: the decision rule (nearest vs. cheapest). That keeps the comparison scientifically clean — any cost gap is attributable to the decision rule alone, not to the baseline having worse data.
- Same full-top-off-to-500mi assumption at every real stop, same pricing-at-destination rule, same corridor filter and candidate set as the optimal solver (reuse `corridor.filter_candidates`'s output directly — do not re-derive candidates separately).
- Feasibility: if the baseline's greedy rule ever can't find a reachable station before running below the trigger and also can't reach the finish, that specific route is marked infeasible for the baseline (should be rare/never, since it only has to find *a* reachable station, not the cheapest one — report it if it ever happens, don't silently skip).

## 2. Code location and rigor

New module: `router/services/baseline_graph.py`, mirroring `fuel_graph.py`'s structure and docstring style (explain the *why*, not just the *what*, same as the existing module's comments on pricing-at-destination). Same standard as the real algorithm, since this is graded:
- Full docstrings explaining the refuel-trigger rationale and the "same data, different decision rule" design choice (so a reviewer reading the code understands the comparison is fair without needing this spec).
- `router/tests/test_baseline_graph.py` with the same depth as `test_fuel_graph.py`: a trigger-point test, a detour-affects-baseline-choice test, a multi-stop test, an infeasible-edge-case test.
- Exposes a `solve(candidates, total_distance_miles, starting_range_miles)` function with the same return shape as `fuel_graph.solve` (`feasible`, `stops`, `total_fuel_cost`, `infeasible_reason`) plus the extra metrics below, so the benchmark script and `fuel_graph.solve` can be called side by side with near-identical code.

## 3. Metrics tracked per route, per algorithm (optimal and baseline)

- `total_fuel_cost` (already have)
- `num_stops`
- `avg_price_per_gallon` — weighted by gallons purchased at each stop, not a flat average of sticker prices
- `total_detour_miles` — sum of `distance_from_route_miles` across all stops actually used (ties directly into the detour logic already built)

Kept deliberately to these four (plus distance, already known) rather than adding more — trip time/speed isn't modeled anywhere in this project, and a "risk margin" metric (how close to empty the baseline gets) would require inventing a new concept not otherwise in the data model. Four clean, directly-computable numbers are easier to defend than a sprawling table.

## 4. Test route sourcing (~40-50 routes)

Derived from the actual station data, not generic guesses. Quick analysis of `data/stations_geocoded.csv` already run: 7,512 stations, 48 states, 3,799 distinct (city, state) pairs. Station density clusters around known interstate hub towns — Effingham IL & Mount Vernon IL (I-57/I-70 junction), Phoenix AZ (I-10), San Antonio TX (I-35), Spokane WA (I-90), Indianapolis IN, Rockford IL, Oklahoma City OK, Dallas TX, Jacksonville FL — plus TX/IL/MI/GA/WI as the top states overall.

Method: build a short list (~12-15) of these station-dense hub cities, programmatically form routes between pairs of them, and keep a distance-stratified sample of ~40-50 covering four bands:
- **Short (<300mi):** should mostly need 0 stops — confirms both algorithms agree trivially, a useful sanity check.
- **Medium (300-700mi):** typically 1-2 stops — where the baseline/optimal gap first becomes visible.
- **Long (700-1200mi):** several stops — gap should widen.
- **Very long (1200mi+):** many stops — the clearest, most dramatic comparison numbers.

Spread across multiple interstate corridor families (I-70/I-57, I-80, I-35, I-10, I-90) rather than clustering on one, so the sample isn't accidentally biased toward one region's pricing.

## 5. Script and storage

One-time (re-runnable) management command, e.g. `router/management/commands/build_benchmark_routes.py`:
1. Generate the ~40-50 (start, finish) city pairs per the sourcing method above.
2. For each: geocode both ends, call OSRM once (reuses the existing dev cache — expect this to take a while the first run, be near-instant on reruns), run corridor filtering once, then run **both** `fuel_graph.solve` and `baseline_graph.solve` against the *same* candidate list and route.
3. Write one committed JSON file, e.g. `data/benchmark_routes.json` — an array of route entries, each with: start/finish names, distance, the optimal result (stops + all 4 metrics), the baseline result (stops + all 4 metrics), and the route GeoJSON for both (they'll usually share most of their geometry but can differ at the stop detours if waypoint routing is used the same way as the live endpoint).
4. The frontend fetches this JSON directly — no new database table, since this data is static and only changes when the script is deliberately re-run.

## 6. Live dual-run in the Find Route tab (custom AND rerun-from-test-case input)

This is the one tab that exists in the frontend today, and both custom typed-in routes and "rerun a precomputed test case" go through it, live — the precomputed JSON from section 5 is a benchmark artifact, not a substitute for actually calling the API again when the evaluator asks to see it run.

- **Two backend endpoints, same shape.** Add `POST /api/route/baseline/` alongside the existing `POST /api/route/`, same request body (`start`, `finish`, `starting_range_miles?`), running `baseline_graph.solve` instead of `fuel_graph.solve`. Both independently do their own full pipeline (geocode → initial OSRM route → corridor filter → solve → final waypointed OSRM call if there are stops) — no shared cache between them. This keeps the backend simple and makes the comparison honest: each number reflects that algorithm's real, independent cost to run, not an artifact of one reusing the other's work.
- **Both responses gain two new fields:** `elapsed_ms` (server-side wall-clock time for that request's whole pipeline) and `osrm_call_count` (1 if the route needed no stops, 2 if it made the second waypointed call — baseline will often be 2 when optimal is also 2, but report it honestly per-request rather than assuming).
- **Frontend sequencing, from one "Plan route" submit:**
  1. Fire the `/api/route/` (optimal) request. The moment it resolves, render its result immediately — map, stops, cost, `elapsed_ms`, `osrm_call_count` — don't wait on baseline.
  2. Immediately after (not in parallel — sequentially, so the UI visibly shows "optimal: done" then "now computing baseline...") fire `/api/route/baseline/`. Show a small loading state in the baseline's card/column until it resolves, then fill it in the same way.
  3. Once both are in, show the same side-by-side comparison (4 metrics + distance + the two new timing/call-count numbers) already specced for the Tests tab in the precomputed case — reuse that same comparison component for both the live and precomputed flow.
- **Rerunning a precomputed test case:** clicking a route in the Tests sidebar section switches to the Find Route tab, pre-fills `start`/`finish`/`starting_range_miles` from that test case, and immediately auto-submits — triggering the exact same live two-call sequence above, not a display of the stored JSON. The stored JSON from `benchmark_routes.json` is only used to populate the Tests list itself (names, distance, at-a-glance stats to browse before picking one) — picking one always re-runs live.
- **Nice-to-have, not required:** since the rerun always calls live, it's cheap to also diff the live result against the stored precomputed one for that same route and flag a mismatch — a free regression check if the backend logic changes later. Worth doing if time allows, not a blocker.

## 7. Frontend surfacing (Tests sidebar)

- A "Tests" section in the left sidebar (alongside the Find Route tab). Lists the ~40-50 routes (or the curated subset chosen later) from `benchmark_routes.json`, grouped or sortable by distance band, showing each one's precomputed headline numbers (distance, stored optimal cost, stored baseline cost, % saved) so the evaluator can browse before picking one to actually run.
- Clicking a route does NOT render its stored result directly — it hands off to the Find Route tab's live rerun flow (section 6).
- If `feasible: false` ever shows up for either side in the stored data, surface it plainly in the list rather than hiding that route.

## 8. Overall Performance section (aggregate dashboard, not per-route)

A third top-level section (alongside Find Route and Tests): "Performance." Where Tests browses routes one at a time, this aggregates across **all** ~40-50 precomputed routes in `benchmark_routes.json` at once — the bird's-eye statistical view that backs up the pitch with "this holds up across a real sample," not just a couple of cherry-picked wins. Pure client-side computation over the same static JSON — no new backend endpoint.

Charts (keep to this set — each earns its place, don't add more for its own sake):

1. **Headline stat row**: average % cheaper (optimal vs baseline) across all routes, total $ saved summed across the whole sample, average stop-count difference. These are the numbers a reviewer reads first.
2. **Scatter plot — trip distance (x) vs % cost savings (y)**, one point per route. Shows whether the advantage scales with trip length (expect it to — longer trips mean more stops, more room to optimize), rather than asserting that with words alone.
3. **Grouped bar chart, one group per distance band (short/medium/long/very-long)**: average optimal cost vs average baseline cost side by side. Makes the per-band pattern (gap widens on longer trips) visible at a glance.
4. **Bar chart**: average number of stops, optimal vs baseline, per distance band — baseline should visibly stop more often.
5. **Distribution of % savings across all routes** (a simple histogram or strip plot) — demonstrates the result is consistent across the sample, not a couple of lucky picks dragging an average up.

Styling: reuse the same two colors as everywhere else (optimal = accent, baseline = the distinct second color already used in Find Route and Tests) consistently across every chart here — a reviewer shouldn't have to re-learn a new color key per section. Use a charting library suited to the React stack already chosen for the frontend (e.g. Recharts) rather than hand-rolling SVG charts.

## Open item deferred intentionally

Final curation down from ~40-50 to a smaller hand-picked demo set (mentioned as a later step) is out of scope for this spec — do that once the full sample's numbers are in hand and it's clear which ones tell the clearest story.
