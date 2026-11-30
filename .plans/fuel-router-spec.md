# Spotter AI Backend Assessment — Fuel-Optimal Route API — Spec

## Source assignment (verbatim intent)

Build a Django API that:
- Takes a start and finish location (both within the USA).
- Returns a map of the route plus optimal (cost-effective) fuel-up locations along it.
- Assumes a 500-mile max vehicle range; multiple fuel stops may be needed.
- Returns total money spent on fuel, assuming 10 miles/gallon.
- Uses the provided `fuel-prices-for-be-assessment.csv` for prices.
- Uses a free map/routing API, found by the candidate.

Requirements: latest stable Django; deliver within 3 days; fast responses; the free
routing API should be called as few times as possible (1 ideal, 2-3 acceptable);
Loom demo (Postman + code walkthrough, ≤5 min); GitHub repo link.

## Why this isn't just "nearest reachable station"

"Optimal mostly means cost effective" is the operative phrase. Picking the nearest
reachable station at each 500-mile cliff is a greedy heuristic and can miss a
globally cheaper plan (e.g. a slightly closer-but-pricier station now forces a
worse station later). This spec instead models it as a **shortest-path problem on
a cost graph** — nodes are candidate stations (plus start/finish), edges connect a
station to every later station within range, edge weight is the $ cost of the fuel
bought to make that hop, and Dijkstra finds the minimum-total-cost path from start
to finish. On this graph (a DAG ordered by distance-along-route), Dijkstra and a
simple forward DP are equivalent; Dijkstra is used for clarity and because it's the
textbook tool for "cheapest path" framing.

## Request / response contract

**Endpoint:** `POST /api/route/`

**Request:**
```json
{
  "start": "Chicago, IL",
  "finish": "Denver, CO",
  "starting_range_miles": 500   // optional, defaults to 500
}
```

**Response (success):**
```json
{
  "distance_miles": 1003.4,
  "route": {
    "type": "LineString",
    "coordinates": [[lon, lat], ...]
  },
  "fuel_stops": {
    "type": "FeatureCollection",
    "features": [
      {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": {
          "name": "PILOT TRAVEL CENTER #1243",
          "city": "Gila Bend", "state": "AZ",
          "price_per_gallon": 3.899,
          "distance_into_trip_miles": 461.2,
          "gallons_purchased": 50.0,
          "cost": 194.95
        }
      }
    ]
  },
  "total_fuel_cost": 389.40,
  "feasible": true,
  "infeasible_reason": null
}
```

**Infeasible case** (rural gap > range between two reachable stations):
same shape, `feasible: false`, `fuel_stops` reflects the partial plan up to the
gap, `infeasible_reason`: e.g. `"no station within 8mi of the route between
mile 410.0 and mile 940.0 (530.0mi gap > 500mi range)"`. Still HTTP 200 — the
route exists and is returned; only the fuel plan is incomplete.

**Error cases (4xx/5xx, no retries):**
- 400 — missing/malformed `start`/`finish`, or geocoded point falls outside the
  continental US bounding box.
- 502 — Nominatim or OSRM call failed or returned a non-success result.

## External call budget (target: 3 total, matches "2-3 acceptable")

1. Geocode `start` via Nominatim → (lat, lon).
2. Geocode `finish` via Nominatim → (lat, lon).
3. One OSRM call (`router.project-osrm.org`) for the route geometry + distance
   between the two geocoded points.

Everything after this — corridor filtering, graph build, Dijkstra, cost math — is
pure local computation against the pre-geocoded station dataset. No per-station
or per-candidate external calls, ever.

## Station dataset: one-time offline geocode build

The 8,152-row CSV has no coordinates — only street/highway + city + state. Options
considered: live-geocoding each row (rate-limited, hours, and would violate the
"few external calls" spirit even as a build step against a live service) vs. a
static city-centroid lookup. Decision: **static lookup.**

- Source a free US city/state → (lat, lon) centroid dataset (e.g. SimpleMaps
  US Cities, free tier, bundled as a small CSV in the repo).
- Management command (`python manage.py build_station_index`) joins the fuel CSV's
  `(City, State)` against the centroid dataset, producing
  `data/stations_geocoded.csv` (or a committed SQLite table) with one row per
  station: name, address, city, state, price, lat, lon.
- This file is **committed to the repo** and loaded at app startup (in-memory, or
  via a small SQLite DB bundled in the image). Render's build step never runs
  this command and never calls a geocoder — build = `pip install` + `migrate`;
  start = `gunicorn`.
- Precision tradeoff: stations in the same city collapse to one point. Acceptable
  because the corridor filter (±8mi) and 500mi hop granularity don't need
  per-address precision.

## Per-request pipeline

1. Geocode `start`, `finish` (Nominatim). Validate both fall inside a continental-
   US bounding box → 400 if not.
2. Call OSRM once for the route: get the route geometry (list of lat/lon points)
   and total distance in miles.
3. **Short-trip fast path:** if `distance_miles <= starting_range_miles`, skip the
   graph entirely → 0 stops, `total_fuel_cost: 0.0`, return immediately.
4. **Corridor filter:** for each of the ~8,152 pre-geocoded stations, compute the
   minimum distance from the station's point to the route polyline (point-to-
   segment haversine distance across consecutive route points). Keep stations
   with distance ≤ 8 miles → candidate list (expected: tens, not thousands, for
   a typical cross-country route).
5. **Projection:** for each candidate, find the nearest point on the route
   polyline and take its cumulative distance-along-route as the station's
   `distance_into_trip_miles`. This is the same nearest-point computation as the
   corridor filter, reused for its position value.
6. **Graph build:** nodes = `start` (distance 0, free), every candidate station
   (ordered by `distance_into_trip_miles`), `finish` (distance = total route
   distance). Directed edge A→B exists iff
   `B.distance_into_trip_miles - A.distance_into_trip_miles <= range_miles`
   (range is `starting_range_miles` leaving `start`, `500` leaving any station —
   full top-off assumed at every stop). Edge weight = gallons needed for that
   hop (`hop_miles / 10`) × A's price per gallon (A is where you buy the fuel
   that carries you to B; buying at `start` costs nothing — tank is already
   full). This is a DAG (edges only go forward in distance order).
7. **Dijkstra** (or equivalent forward DP, since it's a DAG) from `start` to
   `finish`, minimizing total $ cost. If no path exists because some forward gap
   exceeds `range_miles` with no candidate in between, record the gap boundaries
   → `feasible: false` response, as above.
8. Build the response: route GeoJSON from step 2's geometry, `fuel_stops`
   GeoJSON from the winning path's intermediate nodes (excluding start/finish),
   `total_fuel_cost` summed from the winning path's edge weights.

## Why this stays fast and inside the call budget

- Exactly 3 external calls per request, regardless of trip length.
- The expensive-looking parts (corridor filter over 8,152 stations, graph build,
  Dijkstra) are all pure in-memory computation — corridor filtering is O(stations
  × route points), trivially fast at this scale (ms, not seconds); Dijkstra runs
  over a small candidate graph (tens of nodes), not the full 8,152.

## Framework / stack decisions

- Latest stable Django + Django REST Framework (serializer for request
  validation, matches the "latest stable Django" requirement cleanly).
- `services/geocoding.py` — Nominatim client.
- `services/routing.py` — OSRM client.
- `services/corridor.py` — point-to-polyline distance + projection.
- `services/fuel_graph.py` — graph build + Dijkstra + cost math.
- `management/commands/build_station_index.py` — one-time offline geocode build.
- In-memory/file cache (dev convenience only) for geocode+route responses keyed
  by `(start, finish)`, to avoid re-hitting Nominatim/OSRM on every manual retest
  while iterating locally. Not a correctness requirement, not shipped as a
  production cache strategy.
- Tests: pytest + pytest-django, added once the working API is manually verified
  end-to-end — not a gate on the core deadline. Focused on corridor filter, graph
  construction, and Dijkstra cost logic (pure functions, easy to unit test with
  synthetic stations/routes, no mocking of external calls needed for these).
  External-call-dependent code (geocoding/routing clients) gets thin tests with
  mocked HTTP responses if time allows.

## Deployment

- Must run locally via `python manage.py runserver` against a fully working
  local setup — this is verified and iterated on first.
- Also deployed to Render (same pattern as the EcoGraph project), from the same
  codebase, no code branching between environments.
- Render build command: install deps + migrate only. Never geocodes, never calls
  Nominatim/OSRM at build or startup. The geocoded station index ships as a
  committed data file.
- Exact Render service settings (build command, start command, env vars) to be
  written up once the local app is working and tested.

## Deliverables checklist

- [ ] GitHub repo, public, with this spec's structure.
- [ ] Working local server, manually verified against Postman for: a short trip
      (no stops), a long trip (multiple stops), and a rural-gap trip
      (infeasible path).
- [ ] Live Render deployment.
- [ ] Loom (≤5 min): Postman hits against the live/local API + short code
      walkthrough emphasizing the one-OSRM-call constraint and the Dijkstra
      cost-graph framing (ties to Spotter's own FuelSeek positioning).
- [ ] Unit tests for corridor filter, graph build, Dijkstra cost logic (added
      after the core API works, time permitting).
