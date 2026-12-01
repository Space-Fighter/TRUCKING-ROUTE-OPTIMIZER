# Spotter AI — Fuel-Optimal Route API

Give the API a start and a finish in the USA. It returns the driving route, the cheapest set of fuel stops (500-mile range, 10 mpg), and the fuel cost.

- Live API: `https://trucking-route-optimizer-api.onrender.com/api/route/`
- Live frontend: `https://trucking-route-optimizer.onrender.com`

## 1. Index

1. [Index](#1-index)
2. [Metrics we chose, explained](#2-metrics-we-chose-explained)
3. [How we scored](#3-how-we-scored)
4. [How the API works, step by step](#4-how-the-api-works-step-by-step)
   1. [Main route line](#41-main-route-line)
   2. [Choosing fuel stations within 8 miles: brute force vs grid](#42-choosing-fuel-stations-within-8-miles)
   3. [The optimizer, and why approximate offsets save OSRM calls](#43-the-optimizer-and-fewer-osrm-calls)
   4. [Calculating the final cost](#44-calculating-the-final-cost)
5. [Everything else: setup, API usage, tests, deployment, limitations](#5-everything-else)

![Pipeline](docs/readme/pipeline.svg)

---

## 2. Metrics we chose, explained

We compare our **optimal** plan against a **baseline** driver. The baseline drives until a quarter tank is left (125 miles of range), then stops at the next reachable station. It uses the same stations, detours and pricing rules as the optimal plan. The only difference is "nearest" vs "cheapest", so any saving comes from that one decision.

| Metric (API field) | Meaning |
|---|---|
| `total_fuel_cost` (**trip fuel**) | Money spent at fuel stops during the trip. |
| `finish_top_up_cost` (**top-up at destination**) | Cost to refill the tank to full on arrival, at the average price of all stations within 40 mi of the destination. |
| `total_cost_with_top_up` (**total incl. top-up**) | Trip fuel + top-up. Both trucks end full, so this is the fair number. |
| % saved | `(baseline − optimal) ÷ baseline × 100`. We report it **without top-up (unfair)** and **incl. top-up (fair)**. |
| `num_stops` | Number of fuel stops. |
| `avg_price_per_gallon` | Average $/gal, weighted by gallons bought. |
| `total_detour_miles` | Real miles added by leaving the road to reach the stations. |
| `estimated_total_fuel_cost` | The solver's estimate, before checking real road miles. |
| `fuel_warning` | Set if a real road leg is longer than the fuel available (never happened in our benchmarks). |
| `elapsed_ms`, `osrm_call_count` | Speed of the request and number of routing calls. |
| `feasible` / `infeasible_reason` | `false` when no plan can bridge a gap between stations. The route is still returned with HTTP 200. |

**Why the top-up matters.** One-way, the optimal plan arrives nearly empty and the baseline arrives with fuel left. Without a top-up, that leftover fuel counts as free, so the one-way saving looks much bigger than it is.

![Top-up](docs/readme/topup.svg)

**Round trips** (A → B → A, ×1–×4) and **multi-city** trips carry leftover fuel into the next leg and top up once at the end. They measure the same fair thing over a longer run.

![Round trip](docs/readme/roundtrip.svg)

![Per-stop metrics](docs/readme/stop-metrics.svg)

---

## 3. How we scored

All numbers come from 44 benchmark routes (66 mi to 2,295 mi) starting with a full tank. They are stored in `data/benchmark_routes.json` and `data/benchmark_round_trips.json`.

| Trip type | Mean % cheaper than baseline | Notes |
|---|---|---|
| One-way, **without top-up** | 34.4% | **Unfair**: fuel left in the tank counts as free. |
| One-way, **incl. top-up at destination** | **5.0%** (median 4.2%) | Fair. 27 routes that need a stop. 3 routes are slightly negative (−0.9% to −1.5%), because the solver does not yet plan for the final top-up. |
| Round trip ×1 | 5.5% | Incl. top-up. 41 pairs, short routes included. |
| Round trip ×2 | 8.3% | Incl. top-up. |
| Round trip ×3 | 8.7% | Incl. top-up. |
| Round trip ×4 | 9.3% | Incl. top-up. |
| Multi-city (10 chains) | 7.7% | Incl. top-up. |

The fair saving grows with trip length, because the one-time top-up at the end matters less and less. Across all of these trips, the optimal plan was never infeasible. The baseline driver got stranded on 2–4 trips per group.

Other metrics (routes that need stops, full tank):

| Metric | Optimal | Baseline |
|---|---|---|
| Feasible routes | **44 / 44** | 42 / 44 (stranded twice) |
| Avg price paid | **$3.03/gal** | $3.36/gal |
| Avg stops | 3.2 | 2.1 |
| Avg detour | 7.3 mi | 4.2 mi |
| Real road legs longer than the tank | 0 | 0 |

The optimal plan stops slightly more often and drives a few extra miles, but buys fuel 33¢/gal cheaper. On 25 of 27 routes, it pays a lower average price.

---

## 4. How the API works, step by step

### 4.1 Main route line

1. **Nominatim** turns `"Chicago, IL"` into latitude/longitude. Places outside the continental USA get HTTP 400.
2. **OSRM call 1** returns the road route from start to finish: a line made of thousands of points, plus its length in miles.
3. If the trip fits in the starting tank (minus a 10-mile reserve), we stop here: 0 stops, $0, and 1 OSRM call.

### 4.2 Choosing fuel stations within 8 miles

Rule: a station is a candidate if its **shortest (perpendicular) straight-line distance to the route is ≤ 8 miles**.

![Corridor](docs/readme/corridor.svg)

**Geography you need first.** Positions are latitude/longitude degrees, not miles. One degree north is always about 69.1 mi, but one degree east shrinks as you go north. Over one short road segment (2–6 mi), we treat the Earth as flat and convert degrees to miles.

![Lat/lon](docs/readme/latlon.svg)

**Distance from a station to one segment.** Drop a perpendicular from the station to the segment, keep the foot of the perpendicular on the segment, and measure with Pythagoras. The same calculation gives **distance into trip** (where the foot lands along the route).

![Perpendicular](docs/readme/perpendicular.svg)

**Two approaches we explored.** The route is simplified to at most 400 points (≈ 320 segments). There are 7,512 stations.

- **Brute force:** measure every station against every segment, about 2.4 million calculations per route. Correct, but slow in Python.
- **Grid (shipped):**
  1. Cover the map with squares of 0.25° (about 17 × 13 miles).
  2. File each road segment under every square that its box, grown by 8 miles, touches.
  3. For each station, look up its own square. Measure it only against the segments filed there. If the square is empty, skip the station.

  **The grid does not decide which stations are kept.** It only skips work that cannot matter. The same perpendicular formula still decides.

![Brute force vs grid](docs/readme/brute-vs-grid.svg)

**Why the grid is exact.** Any point within 8 miles of a segment lies inside that segment's grown box. Every square the box touches lists the segment, so a nearby station always gets measured against it. We add a 1% margin for rounding.

![Grid exact](docs/readme/grid-exact.svg)

**Result.** Verified against brute force with **0 differences** in kept stations and distances: 74 real routes × 3 corridor widths, plus 300 random routes (also covered by `router/tests/test_corridor.py`).

| Per route (44 benchmark routes) | Distance calculations | Time |
|---|---|---|
| Brute force | 2,413,059 | 3,575 ms |
| Old version (route bounding box, then every segment) | 232,772 | 331 ms |
| **Grid** | **896** | **5.4 ms** |

![Grid results](docs/readme/grid-results.svg)

### 4.3 The optimizer and fewer OSRM calls

Candidate stations, the start and the finish become a graph. An arrow from A to B exists if B is reachable on one tank (≤ 490 mi including B's detour: 500 mi minus the 10-mile reserve). An arrow costs the gallons burned × **B's price**, because you refill to full at B. Arriving at the finish costs $0. **Dijkstra** finds the cheapest path from start to finish. This is the fixed-path "gas station problem" (Khuller, Malekian & Mestre, *To Fill or Not to Fill*).

![Solver](docs/readme/solver.svg)

**Approximate offsets instead of per-station routing.** For the detour to each station, we use its straight-line offset from the corridor step, at no extra cost. Getting real road detours would take about 146 extra OSRM calls per route (or 2–3 extra "table" calls, capped at 100 points each). Instead, after the solver picks the stops, **OSRM call 2** routes through all of them in one request. That gives the real road miles for the bill.

![OSRM calls](docs/readme/osrm-calls.svg)

Accuracy cost of the shortcut: the estimated bill vs the real bill is off by **0.59%** on average (worst case 6.2%). No real leg exceeded the tank.

### 4.4 Calculating the final cost

![Final cost](docs/readme/final-cost.svg)

- **Gallons at each stop** = real leg miles from OSRM call 2 ÷ 10. If the trip started part-full, the first stop also pays for the missing fuel.
- **Cost** = gallons × that station's price. `total_fuel_cost` = the sum.
- `total_detour_miles` = call-2 distance − call-1 distance.
- **Top-up at destination** = (500 − fuel left on arrival) ÷ 10 × average price within 40 mi of the destination.

---

## 5. Everything else

### Setup

```bash
python -m venv venv
source venv/Scripts/activate   # Windows; venv/bin/activate on macOS/Linux
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

Station coordinates are pre-built in `data/stations_geocoded.csv` from city/state centroids. Re-run `python manage.py build_station_index` only if the CSV changes.

### Using the API (Postman)

```bash
curl -X POST http://127.0.0.1:8000/api/route/ -H "Content-Type: application/json" \
  -d '{"start": "Chicago, IL", "finish": "Los Angeles, CA"}'
```

| Endpoint | Body |
|---|---|
| `POST /api/route/` (main) | `{start, finish, starting_range_miles?}` (default 500, range 1–500) |
| `POST /api/route/baseline/` | same, baseline driver |
| `POST /api/trip/`, `/api/trip/baseline/` | `{cities: [A, B, A, ...], starting_range_miles?}` (2–13 cities) |

The response holds the GeoJSON route, the fuel stops as a GeoJSON FeatureCollection, and the metrics from §2. Paste it into [geojson.io](https://geojson.io) to see it on a map.

### Frontend

React + Vite in `frontend/` with three tabs:

- **Find Route:** single destination or multi-city, and round trips.
- **Tests:** the stored benchmarks.
- **Performance:** charts.

### Tests

```bash
pytest router/tests/
```

This covers the solvers, the reserve, part-full starts, infeasible gaps, repricing, top-up, request validation, chained trips, and the corridor and grid (including grid == brute force).

### Deployment (Render)

- **Build:** `./build.sh`. **Start:** `gunicorn config.wsgi:application`.
- **Environment:** `DJANGO_SECRET_KEY`, `DJANGO_DEBUG=false`, `DJANGO_ALLOWED_HOSTS`, `DEV_REQUEST_CACHE_ENABLED=false`.
- No API keys are needed: we use the public Nominatim and OSRM servers.

### Known limitations and next steps

- **Station locations are approximate.** They sit at their city's centre: 92.2% of 8,151 rows were resolved; the rest are mostly Canadian.
- **Straight-line detours** miss road detours such as the far side of a divided highway or backtracking. The 0.59% average error above measures the impact.
- **Always filling to full** is not always cheapest: buying just enough at an expensive station can be better.
- **The solver ignores the final top-up.** This causes the 3 slightly negative one-way results and 1 round-trip case.
- **No wider-radius retry** when a rural gap makes a trip infeasible.

More detail on the design decisions: [ASSESSMENT_NOTES.md](ASSESSMENT_NOTES.md). Architecture diagrams: [docs/architecture/](docs/architecture/previews/).
