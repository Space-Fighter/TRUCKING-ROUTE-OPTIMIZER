# Spotter AI — Fuel-Optimal Route API

Give the API a start and a finish in the USA. It returns the driving route, the cheapest set of fuel stops (500-mile range, 10 mpg), and the fuel cost.

## 1. Index

**Call the live API right now** (deployed on Render, nothing to install):

```bash
curl -X POST https://trucking-route-optimizer-api.onrender.com/api/route/ \
  -H "Content-Type: application/json" \
  -d '{"start": "Chicago, IL", "finish": "Dallas, TX"}'
```

The response holds the route, 3 fuel stops, `total_fuel_cost: 142.93`, and `osrm_call_count: 2`. A request takes about 2–3 s (2.35 s average over 44 routes, see §3). If the server has been idle, the first call can take up to a minute while Render wakes it up. Live frontend: https://trucking-route-optimizer.onrender.com

1. [Index](#1-index)
2. [Metrics we chose, explained](#2-metrics-we-chose-explained)
3. [How we scored](#3-how-we-scored)
4. [How the API works, step by step](#4-how-the-api-works-step-by-step)
   1. [Main route line](#41-main-route-line)
   2. [Choosing fuel stations within 8 miles: brute force vs grid](#42-choosing-fuel-stations-within-8-miles)
   3. [The optimizer, and why approximate offsets save OSRM calls](#43-the-optimizer-and-fewer-osrm-calls)
   4. [Calculating the final cost](#44-calculating-the-final-cost)
5. [API reference](#5-api-reference)
6. [Download, install and run](#6-download-install-and-run)
   1. [Install (git clone)](#61-install)
   2. [Run locally](#62-run-locally)
   3. [Test with Postman](#63-test-with-postman)
7. [Everything else: frontend, tests, deployment, limitations](#7-everything-else)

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

### Speed: how long the API takes

We called the **live Render API** (`POST /api/route/`) once for each of the 44 benchmark routes, one after another, on 1 Dec 2026. "Server time" is the `elapsed_ms` field the API returns: the time from receiving the request to sending the answer, including every external call.

Distance bands use real road miles from OSRM:

| Band | Road distance | Routes | Avg server time | Median | OSRM calls | Our own computation |
|---|---|---|---|---|---|---|
| Short | under 300 mi | 6 | **1.42 s** | 1.44 s | 1 (fits in one tank, no stop) | none, skipped |
| Medium | 300–700 mi | 13 | **1.73 s** | 1.76 s | 1–2 | 5 ms |
| Long | 700–1,200 mi | 14 | **2.90 s** | 2.41 s | 2 | 15 ms |
| Very long | 1,200 mi and over | 11 | **2.87 s** | 2.66 s | 2 | 12 ms |
| **All** | 66–2,295 mi | **44** | **2.35 s** | 2.30 s | 1–2 | **10 ms** |

![API time](docs/readme/api-time.svg)

- **Almost all the time is spent waiting on the free public services:** 2 Nominatim geocodes plus 1–2 OSRM route calls. Our own work (finding stations near the route and running the optimizer) takes about **10 ms on average**. We measured it locally on the same 44 routes.
- **The long-band average includes one slow outlier (8.7 s),** most likely a slow response from a public map service. The median, 2.41 s, is more typical.
- **Short trips are fastest:** they fit in one tank, so the API makes 1 OSRM call and skips the station search entirely.
- **3 of the 44 first attempts returned HTTP 502,** because a public map service timed out. Retried a few seconds later, all 3 succeeded; the table uses the successful calls.
- **Client-side time** (measured from our machine, including the network to Render) averaged **3.0 s**.
- **If Render's server has been idle,** the first request can take up to a minute while it wakes up. These measurements were taken after a warm-up call.

---

## 4. How the API works, step by step

![Pipeline](docs/readme/pipeline.svg)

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

**Formulas used** (R = 3,958.8 miles, the Earth's radius; angles in radians inside sin and cos):

1. **Miles per degree.** $1^\circ = R \cdot \frac{\pi}{180} \approx 69.1$ miles of latitude. One degree of longitude is $69.1 \cdot \cos(\text{latitude})$ miles.
2. **Road length between two points** (haversine, used to measure miles along the route):

   $$d = 2R \cdot \arcsin\sqrt{\sin^2\frac{\Delta\varphi}{2} + \cos\varphi_1 \cos\varphi_2 \sin^2\frac{\Delta\lambda}{2}}$$

   where $\varphi$ is latitude and $\lambda$ is longitude. Adding these up point by point gives each road point's cumulative mileage.
3. **Flat-map conversion for one segment.** Take the segment's midpoint ($\varphi_0, \lambda_0$) as the origin:

   $$x = (\lambda - \lambda_0)\cdot\frac{\pi}{180}\cdot R \cdot \cos\varphi_0, \qquad y = (\varphi - \varphi_0)\cdot\frac{\pi}{180}\cdot R$$

   After this, A, B and the station P are points on a flat plane, measured in miles.
4. **Foot of the perpendicular from station P to segment AB:**

   $$t = \frac{(P - A)\cdot(B - A)}{\lvert B - A \rvert^2}, \qquad t \leftarrow \min(1, \max(0, t)), \qquad C = A + t\,(B - A)$$

5. **Distance from the station to the segment** (Pythagoras):

   $$\text{distance} = \lvert P - C \rvert = \sqrt{(P_x - C_x)^2 + (P_y - C_y)^2}$$

   Over the whole road, a station's distance is the smallest value over all the segments it's measured against. It's a candidate if that's ≤ 8 miles.
6. **Distance into the trip** (where the station sits along the route):

   $$\text{distance\_into\_trip} = \text{miles}(A) + t \cdot \big(\text{miles}(B) - \text{miles}(A)\big)$$

7. **Grid square of a point:** $\text{row} = \lfloor \text{lat} / 0.25 \rfloor$, $\text{col} = \lfloor \text{lon} / 0.25 \rfloor$.
8. **How much a segment's box is grown** before it's filed into squares:

   $$\Delta\text{lat} = \frac{8}{69.1} \times 1.01 \approx 0.117^\circ, \qquad \Delta\text{lon} = \frac{8}{69.1 \cdot \cos(\text{mid-latitude})} \times 1.01$$

9. **Work done:** brute force = (number of stations) × (number of segments). The bounding box = (stations inside the box) × (number of segments). The grid = the sum, over the stations not skipped, of the segments filed in each station's square.

**Three approaches we tried.** All three answer the same question, for every station: *what is the shortest distance from this station to the road, and is it 8 miles or less?* They give exactly the same candidates. The only difference is **which pieces of road each station is measured against**, and so how much work is done.

Inputs, for a typical route:
- **The road.** OSRM returns thousands of points. We keep at most 400 of them, which gives about **320 straight pieces (segments)**. Each point also keeps its real cumulative mileage from the full route.
- **The stations.** **7,512** of them, at 3,794 distinct locations, because many share a city centre. Each distinct location is measured once.
- **One distance check** = the perpendicular-distance calculation shown above, for one station against one segment.

![Three methods](docs/readme/three-methods.svg)

#### Approach 1: brute force (exhaustive search)

Measure every station against every segment, and keep the closest result.

```text
for each station S:                                  # 7,512 stations
    best = infinity
    for each segment G of the road:                  # ~320 segments
        d, along = perpendicular_distance(S, G)      # the formula above
        if d < best:
            best, best_along = d, along
    if best <= 8 miles:
        keep S as a candidate, with distance_from_route = best
                                    and distance_into_trip = best_along
sort candidates by distance_into_trip
```

- **Work:** 7,512 × ~320 ≈ **2.4 million distance checks** per route, about **3.6 s**.
- **Upside:** simple and obviously correct, so it's our reference answer.
- **Downside:** almost all of that work is wasted. A station in Maine is measured against every segment of a Texas route.

#### Approach 2: bounding-box filter (the first fix)

Draw one rectangle around the whole route, grow it by 8 miles on every side, and skip every station outside it. The rectangle is aligned with north–south and east–west, also called an axis-aligned bounding box (AABB). Stations inside the rectangle are still measured against **every** segment.

```text
box = smallest rectangle containing every road point
grow box by 8 miles on every side                    # in degrees: see "Why the grid is exact" below

for each station S:
    if S is outside box:
        skip S                                       # 0 distance checks
        continue
    (same as brute force: measure S against every segment, keep the closest)
    if best <= 8 miles:
        keep S as a candidate
```

- **Work:** about **233,000 distance checks**, **331 ms** per route. That's 10× better than brute force.
- **Weakness:** the box is one rectangle for the whole trip. On a long diagonal route, like Spokane → Knoxville, it covers half the country. Thousands of stations end up inside the box but hundreds of miles from the road, and each one is still measured against every segment.

#### Approach 3: uniform grid spatial index, also called spatial hashing (shipped)

Use many small boxes instead of one big one. The map is covered by a fixed grid of squares. Each segment is filed under the squares near it, and each station is measured only against the segments filed in **its own square**.

```text
# Step 1: build the grid from the road (done once per request, ~320 segments)
SQUARE = 0.25 degrees                                # about 17 miles tall, 13 miles wide at 40°N
grid = empty map: square -> list of segment numbers

for each segment G (numbered in order along the road):
    box = smallest rectangle containing G's two end points
    grow box by 8 miles on every side, plus 1% safety margin
    for each square that box touches:
        grid[square].append(G)

# Step 2: check each station only against the segments in its own square
for each station S:
    square = the square S sits in                    # one quick lookup
    nearby = grid[square]
    if nearby is empty:
        skip S                                       # no road within 8 miles: 0 distance checks
        continue
    best = infinity
    for each segment G in nearby:                    # usually just a handful
        d, along = perpendicular_distance(S, G)
        if d < best:
            best, best_along = d, along
    if best <= 8 miles:
        keep S as a candidate
sort candidates by distance_into_trip
```

- **Work:** about **896 distance checks**, **5.4 ms** per route. That's **~660× faster than brute force** and ~60× faster than the bounding box.
- **Why it's fast:** almost every station sits in a square with no road nearby, so it's skipped after one lookup. Stations next to the road check only the few segments that pass close by.
- **What it doesn't change:** the grid never decides which stations are kept. It only skips work that can't matter. The same perpendicular-distance formula, with the same 8-mile rule, still decides. That's why the candidates and their distances are identical to brute force.

Code: `router/services/corridor.py`.
- `_build_segment_grid` is Step 1.
- `_grid_cell` finds a point's square.
- `_project_near` measures a station against only the listed segments.
- `filter_candidates` runs Step 2.

**Why the grid is exact (never misses a station).** Suppose a station is within 8 miles of some segment. Then it must lie inside that segment's box grown by 8 miles. That grown box touches the station's square, so the segment was filed under that square, and the station gets measured against it.

The growing is done in degrees:
- **Up and down:** 8 ÷ 69.1 ≈ **0.116°** of latitude.
- **Sideways:** 8 ÷ (69.1 × cos(latitude)) of longitude, which is **0.151°** at 40°N. A degree of longitude is shorter further north, so the box grows wider there.
- **Plus 1%,** so rounding errors at the edge can't drop a segment.

Filing a segment under one extra square costs one extra check; missing one would lose a candidate.

![Grid exact](docs/readme/grid-exact.svg)

**Result.** Verified against brute force with **0 differences** in kept stations and distances: 74 real routes × 3 corridor widths, plus 300 random routes (also covered by `router/tests/test_corridor.py`).

| Per route (44 benchmark routes) | Distance calculations | Time |
|---|---|---|
| Brute force | 2,413,059 | 3,575 ms |
| Bounding-box filter (first fix) | 232,772 | 331 ms |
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

## 5. API reference

Base URL: `https://trucking-route-optimizer-api.onrender.com` (live), or `http://127.0.0.1:8000` (local). All POST bodies are JSON.

![API map](docs/readme/api-map.svg)

| Endpoint | What it does | Request body | Main response fields |
|---|---|---|---|
| `POST /api/route/` | Cheapest fuel stops from start to finish: the main API | `{"start": "Chicago, IL", "finish": "Dallas, TX", "starting_range_miles": 500}` (the last field is optional, 1–500, default 500 = full tank) | `route` (GeoJSON line), `fuel_stops` (GeoJSON points with price, gallons, cost), `total_fuel_cost`, `finish_top_up_cost`, `total_cost_with_top_up`, `num_stops`, `avg_price_per_gallon`, `total_detour_miles`, `distance_miles`, `feasible`, `elapsed_ms`, `osrm_call_count` |
| `POST /api/route/baseline/` | The same trip planned like a typical driver (fill up after 75% of the tank is used, at the next station). Used to measure savings. | same as `/api/route/` | same as `/api/route/` |
| `POST /api/trip/` | Round trip or multi-city trip, cheapest stops. Fuel left after each leg carries into the next. The tank is topped up to full at the end. | `{"cities": ["Chicago, IL", "Denver, CO", "Chicago, IL"], "starting_range_miles": 500}` (2–13 cities) | `total_fuel_cost` (incl. top-up), `trip_fuel_cost`, `return_full_cost` (top-up), `legs` (one entry per leg), `routes`, `num_stops`, `total_distance_miles`, `elapsed_ms`, `osrm_call_count` |
| `POST /api/trip/baseline/` | `/api/trip/` with the typical driver | same as `/api/trip/` | same as `/api/trip/` |
| `GET /data/benchmark_routes.json` | Precomputed one-way results for 44 test routes (used by the Tests tab) | none | list of routes with `optimal` and `baseline` results |
| `GET /data/benchmark_round_trips.json` | Precomputed round-trip and multi-city results and their summary | none | `summary`, `trips` |
| `GET /` | Health check | none | `{"status": "ok", "usage": ...}` |

**Status codes**

| Code | When |
|---|---|
| `200` | Success. `feasible: false` with an `infeasible_reason` means the route exists but no station chain can bridge a rural gap; the route is still returned. |
| `400` | Missing or invalid field, `starting_range_miles` outside 1–500, or a place outside the continental USA. |
| `502` | Nominatim or OSRM failed or timed out. |

What happens inside one `/api/route/` call is explained step by step in [§4](#4-how-the-api-works-step-by-step). `/api/trip/` runs the same pipeline once per leg and carries the fuel over ([round-trip diagram in §2](#2-metrics-we-chose-explained)).

---

## 6. Download, install and run

### 6.1 Install

You need Python 3.10+ and Git. Node 18+ is only needed for the optional frontend.

```bash
git clone https://github.com/Space-Fighter/TRUCKING-ROUTE-OPTIMIZER.git
cd TRUCKING-ROUTE-OPTIMIZER
python -m venv venv
venv\Scripts\activate            # Windows   (macOS/Linux: source venv/bin/activate)
pip install -r requirements.txt
python manage.py migrate
```

No API keys or `.env` file are needed. The station coordinates already ship in `data/stations_geocoded.csv`.

### 6.2 Run locally

```bash
python manage.py runserver        # API at http://127.0.0.1:8000
```

Quick check:

```bash
curl -X POST http://127.0.0.1:8000/api/route/ -H "Content-Type: application/json" -d "{\"start\": \"Chicago, IL\", \"finish\": \"Dallas, TX\"}"
```

Optional frontend, in a second terminal:

```bash
cd frontend
npm install
npm run dev                       # http://localhost:5173, forwards /api to port 8000
```

Run the tests: `pytest router/tests/` (57 tests).

### 6.3 Test with Postman

1. New request → method **POST** → URL `https://trucking-route-optimizer-api.onrender.com/api/route/` (or `http://127.0.0.1:8000/api/route/` locally).
2. **Body** → **raw** → **JSON**, and paste:
   ```json
   {"start": "Chicago, IL", "finish": "Dallas, TX"}
   ```
3. Click **Send**. You get the route, the fuel stops and the costs.
4. To see the map, paste `route` or `fuel_stops` into [geojson.io](https://geojson.io).

![Postman](docs/readme/postman.svg)

Other bodies worth trying:

| Try | Endpoint | Body |
|---|---|---|
| Short trip, no stop needed | `/api/route/` | `{"start": "Dallas, TX", "finish": "Oklahoma City, OK"}` |
| Part-full tank | `/api/route/` | `{"start": "Chicago, IL", "finish": "Dallas, TX", "starting_range_miles": 150}` |
| Compare with a typical driver | `/api/route/baseline/` | `{"start": "Chicago, IL", "finish": "Dallas, TX"}` |
| Round trip | `/api/trip/` | `{"cities": ["Chicago, IL", "Dallas, TX", "Chicago, IL"]}` |
| Error: outside the USA | `/api/route/` | `{"start": "Paris, France", "finish": "Dallas, TX"}` → 400 |

---

## 7. Everything else

### Frontend

React + Vite in `frontend/` with three tabs:

- **Find Route:** single destination or multi-city, and round trips.
- **Tests:** the stored benchmarks.
- **Performance:** charts.

### Tests

`pytest router/tests/` (57 tests) covers the solvers, the reserve, part-full starts, infeasible gaps, repricing, top-up, request validation, chained trips, and the corridor and grid (including grid == brute force).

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
