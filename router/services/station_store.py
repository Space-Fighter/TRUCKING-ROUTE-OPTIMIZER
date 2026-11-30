"""Loads the pre-geocoded station CSV into memory once per process.

STATIONS_GEOCODED_CSV is committed to the repo and built offline by
`manage.py build_station_index` — this module never geocodes anything itself.
"""
import csv
import functools

from django.conf import settings


@functools.lru_cache(maxsize=1)
def get_stations() -> list[dict]:
    path = settings.STATIONS_GEOCODED_CSV
    if not path.exists():
        raise FileNotFoundError(
            f"{path} does not exist — run `python manage.py build_station_index` first."
        )
    stations = []
    with open(path, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            stations.append({
                "opis_id": row["opis_id"],
                "name": row["name"],
                "address": row["address"],
                "city": row["city"],
                "state": row["state"],
                "price_per_gallon": float(row["price_per_gallon"]),
                "lat": float(row["lat"]),
                "lon": float(row["lon"]),
            })
    return stations
