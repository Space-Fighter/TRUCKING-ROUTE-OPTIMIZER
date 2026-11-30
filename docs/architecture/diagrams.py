"""Architecture diagrams for the Spotter AI fuel-optimal route assessment.

Source of truth for docs/architecture/spotter-fuel-router.excalidraw.
Reflects .plans/fuel-router-spec.md. Regenerate: python docs/architecture/diagrams.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..",
                                 ".claude", "skills", "excalidraw-architecture", "scripts"))
from excal import Sheet, MUTED  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "spotter-fuel-router.excalidraw")

S = Sheet(max_row_width=2600)

# ===========================================================================
# Frame 1 — System architecture: modules, external services, data stores
# ===========================================================================
with S.frame("system", "System architecture", 2220, 960,
             "Django API, its services, the two external calls, and the pre-geocoded station store"):
    S.text(40, 118, "RUNTIME — one HTTP request", 20, color=MUTED, key="t_runtime")
    S.text(960, 705, "BUILD TIME — run once, offline; Render build never runs this", 20,
           color=MUTED, key="t_build")

    S.box("client", 40, 200, 260, 120, "Postman / caller", "pink")
    S.box("view", 520, 140, 300, 260, "Django view\nPOST /api/route/\nvalidates request", "blue")

    S.box("geocoding", 1040, 40, 300, 110, "services/geocoding.py\n(Nominatim client)", "cyan")
    S.box("routing", 1040, 190, 300, 110, "services/routing.py\n(OSRM client)", "cyan")
    S.box("corridor", 1040, 320, 300, 110, "services/corridor.py\ncorridor filter + projection", "cyan")
    S.box("fuel_graph", 1040, 560, 300, 130, "services/fuel_graph.py\ngraph build + Dijkstra", "cyan")

    S.box("nominatim", 1560, 40, 280, 110, "Nominatim\ngeocode API (×2)", "yellow")
    S.box("osrm", 1560, 190, 280, 110, "OSRM\nrouter.project-osrm.org (×1)", "yellow")
    S.box("store", 1560, 320, 280, 110, "stations_geocoded\ncommitted CSV/SQLite\n~8,152 rows, lat/lon filled", "violet")

    S.note("devcache", 1900, 190, 280, 150,
           "(start,finish) local cache\n\ndev convenience only —\nnot a correctness requirement",
           "gray")

    S.arrow("client", "view", "POST start, finish", offset=-60)
    S.arrow("view", "client", "200: route + stops + cost", offset=-60)

    S.arrow("view", "geocoding", "geocode(start)\ngeocode(finish)")
    S.arrow("geocoding", "nominatim", "HTTP ×2")
    S.arrow("view", "routing", "route(coords)")
    S.arrow("routing", "osrm", "HTTP ×1")
    S.arrow("view", "corridor", "filter + project\ncandidates")
    S.arrow("store", "corridor", "stations (lat/lon,\nprice)")
    S.arrow("corridor", "fuel_graph", "candidates +\ndistance-into-trip")
    S.arrow("view", "fuel_graph", "")

    S.cylinder("raw_csv", 960, 760, 260, 140, "fuel-prices csv\n8,152 rows\n(no lat/lon)")
    S.cylinder("centroids", 1300, 760, 260, 140, "US city centroids\n(static free dataset)")
    S.proposed("build_cmd", 1560, 760, 280, 110,
               "manage.py build_station_index", "gray")
    S.arrow("raw_csv", "build_cmd", "")
    S.arrow("centroids", "build_cmd", "")
    S.arrow("build_cmd", "store", "writes once")

S.save(OUT)

# ===========================================================================
# Frame 2 — Request sequence
# ===========================================================================
with S.frame("sequence", "Request sequence", 2080, 1100,
             "One POST /api/route/ call, in order — exactly 3 external calls"):
    cx_client = S.lifeline("client", 40, 140, 260, 900, "Postman", "pink")
    cx_view = S.lifeline("view", 440, 140, 260, 900, "Django view", "blue")
    cx_nom = S.lifeline("nominatim", 840, 140, 260, 900, "Nominatim", "yellow")
    cx_osrm = S.lifeline("osrm", 1240, 140, 260, 900, "OSRM", "yellow")
    cx_local = S.lifeline("local", 1640, 140, 260, 900, "Local compute\n(corridor+graph+Dijkstra)", "cyan")

    S.message(cx_client, cx_view, 260, "1. POST {start, finish}")
    S.message(cx_view, cx_nom, 320, "2. geocode(start)")
    S.message(cx_nom, cx_view, 370, "lat/lon", style="dashed")
    S.message(cx_view, cx_nom, 430, "3. geocode(finish)")
    S.message(cx_nom, cx_view, 480, "lat/lon", style="dashed")
    S.message(cx_view, cx_osrm, 540, "4. route(coords)")
    S.message(cx_osrm, cx_view, 590, "geometry + distance", style="dashed")
    S.message(cx_view, cx_local, 660, "5. filter + build + solve")
    S.note("steps", 1640 + 40, 710, 480, 190,
           "Local compute (no network):\n"
           "• corridor filter (±8mi of route)\n"
           "• project candidates onto route\n"
           "• build forward-reachability DAG\n"
           "• Dijkstra: min-$ path start→finish",
           "cyan", size=16)
    S.message(cx_local, cx_view, 930, "winning path (or gap)", style="dashed")
    S.message(cx_view, cx_client, 970, "6. 200 OK: route + stops + cost", style="dashed")

S.save(OUT)

# ===========================================================================
# Frame 3 — Fuel-stop decision flow
# ===========================================================================
with S.frame("decision", "Fuel-stop decision flow", 1860, 1600,
             "What the view does with the geocoded route before responding"):
    S.box("start", 900, 20, 300, 90, "Request\n(start, finish, range)", "pink", shape="ellipse")
    S.box("calls", 860, 180, 380, 110, "Geocode ×2 + OSRM route\n(3 external calls total)", "yellow")
    S.box("d1", 900, 350, 300, 150, "distance ≤\nstarting_range_miles?", "blue", shape="diamond")
    S.box("short", 1400, 360, 320, 120, "0 stops\ntotal_fuel_cost = $0", "green")

    S.box("corridor2", 860, 560, 380, 110, "corridor filter (±8mi)\n+ project onto route", "cyan")
    S.box("graphbuild", 860, 730, 380, 130, "build DAG:\nnodes = stations + start + finish\nedge if ≤ 500mi forward", "cyan")
    S.box("dijkstra", 860, 920, 380, 110, "Dijkstra:\nmin-$ path start → finish", "cyan")
    S.box("d2", 900, 1090, 300, 150, "cost-minimal path\nreaches finish?", "blue", shape="diamond")

    S.box("feasible", 560, 1300, 360, 130, "feasible: true\nfuel_stops + total_fuel_cost", "green")
    S.box("infeasible", 1020, 1300, 380, 140, "feasible: false\ninfeasible_reason: gap\n(still HTTP 200)", "red")
    S.box("end", 860, 1490, 380, 90, "JSON response", "pink", shape="ellipse")

    S.arrow("start", "calls", "")
    S.arrow("calls", "d1", "")
    S.arrow("d1", "short", "yes")
    S.arrow("d1", "corridor2", "no")
    S.arrow("corridor2", "graphbuild", "")
    S.arrow("graphbuild", "dijkstra", "")
    S.arrow("dijkstra", "d2", "")
    S.arrow("d2", "feasible", "yes")
    S.arrow("d2", "infeasible", "no")
    S.arrow("feasible", "end", "")
    S.arrow("infeasible", "end", "")
    S.arrow("short", "end", "", via=[(1780, 1535)])

S.save(OUT)

print("done")
