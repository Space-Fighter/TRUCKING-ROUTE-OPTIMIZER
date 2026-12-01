# Spotter AI — Fuel-Optimal Route API

Backend take-home assessment. Given a start and finish location in the USA, the
API returns the driving route, the cost-optimal sequence of fuel stops (vehicle
range: 500mi, 10mpg), and the total fuel cost for the trip.

Full design rationale: [.plans/fuel-router-spec.md](.plans/fuel-router-spec.md).
Architecture diagrams: [docs/architecture/](docs/architecture/previews/).

## How it works, in one paragraph

One OSRM call gets the route geometry. Every fuel station within 8 miles of
that route is a candidate; each is projected onto the route to get its
"distance into the trip" and its own offset off the corridor (the detour
needed to actually reach it). Candidates (plus start/finish) become nodes in a
DAG — an edge connects station A to station B if B is reachable on one
500-mile tank from A, detour included — and Dijkstra finds the cheapest
sequence of stops across that DAG, pricing each stop by how far you drove
(detour included) since the last fill-up, because the tank is always topped
back off to full. If that plan includes any stops, a second OSRM call —
passing start, every chosen stop, and finish as one ordered waypoint list — gets
the real route that actually passes through them, used as the final map; trips
needing zero stops skip this call entirely and reuse the first route as-is.
Two Nominatim geocode calls (start, finish) plus one or two OSRM calls:
comfortably inside the assignment's "two or three routing calls acceptable."

## Setup

```bash
python -m venv venv
source venv/Scripts/activate   # Windows; use `source venv/bin/activate` on macOS/Linux
pip install -r requirements.txt
python manage.py build_station_index   # one-time, offline — fills in station lat/lon
python manage.py migrate
python manage.py runserver
```

`build_station_index` only needs to run once (its output,
`data/stations_geocoded.csv`, is committed) — re-run it only if
`fuel-prices-for-be-assessment.csv` or `data/us_city_centroids.csv` changes.

## Try it

```bash
curl -X POST http://127.0.0.1:8000/api/route/ \
  -H "Content-Type: application/json" \
  -d '{"start": "Chicago, IL", "finish": "Los Angeles, CA"}'
```

Request body:

| Field | Required | Notes |
|---|---|---|
| `start` | yes | Free-text place name, e.g. `"Chicago, IL"` |
| `finish` | yes | Same |
| `starting_range_miles` | no | Defaults to 500 (full tank) |

For a chained itinerary, use `POST /api/trip/` (or `/api/trip/baseline/`) with
2–13 city names. Fuel left after each leg carries into the next leg, and the
response includes per-leg routes and costs.

```bash
curl -X POST http://127.0.0.1:8000/api/trip/ \
  -H "Content-Type: application/json" \
  -d '{"cities": ["Chicago, IL", "Denver, CO", "Chicago, IL"]}'
```

Response:

```json
{
  "distance_miles": 2018.1,
  "route": {"type": "LineString", "coordinates": [[lon, lat], ...]},
  "fuel_stops": {
    "type": "FeatureCollection",
    "features": [
      {"type": "Feature", "geometry": {"type": "Point", "coordinates": [lon, lat]},
       "properties": {"name": "...", "city": "...", "state": "...",
                       "price_per_gallon": 2.899, "distance_into_trip_miles": 206.0,
                       "gallons_purchased": 20.6, "cost": 61.52}}
    ]
  },
  "total_fuel_cost": 469.21,
  "feasible": true,
  "infeasible_reason": null
}
```

Trips shorter than the vehicle's range return `feasible: true` with zero stops
and `total_fuel_cost: 0`. A route with a rural gap too wide to bridge returns
HTTP 200 with `feasible: false` and a human-readable `infeasible_reason` naming
the gap — the route itself is still valid even if no fuel plan is.

To see the route visually: paste the `route` + `fuel_stops` GeoJSON into
[geojson.io](https://geojson.io).

## Known limitation: station coverage

`fuel-prices-for-be-assessment.csv` has no coordinates, only
street/city/state. Coordinates are filled in once, offline, by joining against
a free static city/state centroid dataset derived from GeoNames (see
`data/us_city_centroids.csv`), not by live-geocoding 8,151 addresses. This
resolves **92.2%** of stations (7,512 of 8,151) — the unresolved 7.8% are
almost entirely genuine Canadian stations in the source file (Ontario, Alberta,
etc. — out of scope for a USA-only router) plus a handful of US places not in
the centroid dataset. Unresolved stations are simply invisible to the
optimizer; this is a documented tradeoff, not a silent failure.

## Tests

```bash
pytest
```

Covers the corridor filter (point-to-polyline projection), the DAG/Dijkstra
graph construction, and the cost model (short trips, cheapest-path selection,
infeasible-gap reporting). External-call-dependent code (geocoding/routing
clients) is thin by design and exercised via the manual Postman tests above.

## Deployment (Render)

1. Push this repo to GitHub.
2. In Render: **New > Web Service**, connect the repo.
3. **Build Command:** `./build.sh`
4. **Start Command:** `gunicorn config.wsgi:application`
5. **Environment variables:**
   - `DJANGO_SECRET_KEY` — any random string (Render can generate one)
   - `DJANGO_DEBUG` — `false`
   - `DJANGO_ALLOWED_HOSTS` — your Render hostname, e.g. `spotter-fuel-router.onrender.com`
   - `DEV_REQUEST_CACHE_ENABLED` — `false` (the cache defaults to `DEBUG`, but set this explicitly in production)
6. Deploy. Render only installs dependencies, collects static files, and runs
   migrations — it never geocodes anything; `data/stations_geocoded.csv` ships
   pre-built in the repo.

No API keys needed for routing/geocoding — both Nominatim and OSRM's public
demo servers are used anonymously, identically in local and Render
environments.

For meaningful `elapsed_ms` comparisons between the optimal and baseline
endpoints, measure with `DEV_REQUEST_CACHE_ENABLED=false`; otherwise the second
request may reuse geocoding and routing responses cached by the first.

## Precomputed benchmarks

`python manage.py build_benchmark_routes` regenerates the 44 one-way cases in
`data/benchmark_routes.json`. Stored route geometry is simplified at 0.05-mile
tolerance; live API routes remain unchanged. For fuel costs, the solver's
estimated value is exposed as `estimated_total_fuel_cost`, while plans with
stops are repriced from the final OSRM route's purchased legs.

`python manage.py build_benchmark_round_trips` writes
`data/benchmark_round_trips.json`, carrying remaining fuel across one and
three round trips and ten multi-city chains, then pricing the final fill to a
full tank at the average corridor-station price near the destination.
