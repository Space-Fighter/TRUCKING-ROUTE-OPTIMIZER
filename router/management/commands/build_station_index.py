"""One-time, offline build: join the fuel-price CSV's (city, state) against a
static free US city/state centroid dataset to fill in lat/lon.

Run locally, commit the output (STATIONS_GEOCODED_CSV) to the repo. Never run
this as part of a Render build/deploy or at app startup — see
.plans/fuel-router-spec.md.

Usage: python manage.py build_station_index
"""
import csv
import re

from django.conf import settings
from django.core.management.base import BaseCommand

_ABBREVIATIONS = {
    "st": "saint",
    "ste": "sainte",
    "mt": "mount",
    "ft": "fort",
}


def _normalize(city: str, state: str):
    c = city.strip().lower().replace("'", "").replace(".", "")
    c = re.sub(r"[-_]", " ", c)
    c = re.sub(r"\s+", " ", c).strip()
    words = [_ABBREVIATIONS.get(w, w) for w in c.split(" ")]
    c = " ".join(words)
    return c, state.strip().upper()


def _normalize_nospace(city: str, state: str):
    c, s = _normalize(city, state)
    return c.replace(" ", ""), s


class Command(BaseCommand):
    help = "Geocode fuel-prices-for-be-assessment.csv via a static city/state centroid lookup."

    def handle(self, *args, **options):
        centroids = {}
        centroids_nospace = {}
        with open(settings.US_CITY_CENTROIDS_CSV, encoding="utf-8") as f:
            for row in csv.DictReader(f):
                key = _normalize(row["city"], row["state"])
                centroids[key] = (row["lat"], row["lon"])
                centroids_nospace[_normalize_nospace(row["city"], row["state"])] = (row["lat"], row["lon"])

        total = 0
        matched = 0
        out_rows = []
        with open(settings.FUEL_PRICES_CSV, encoding="utf-8") as f:
            for row in csv.DictReader(f):
                total += 1
                key = _normalize(row["City"], row["State"])
                key_ns = _normalize_nospace(row["City"], row["State"])
                coords = centroids.get(key) or centroids_nospace.get(key_ns)
                if coords is None:
                    continue
                matched += 1
                out_rows.append({
                    "opis_id": row["OPIS Truckstop ID"].strip(),
                    "name": row["Truckstop Name"].strip(),
                    "address": row["Address"].strip(),
                    "city": row["City"].strip(),
                    "state": row["State"].strip(),
                    "price_per_gallon": row["Retail Price"].strip(),
                    "lat": coords[0],
                    "lon": coords[1],
                })

        settings.STATIONS_GEOCODED_CSV.parent.mkdir(parents=True, exist_ok=True)
        with open(settings.STATIONS_GEOCODED_CSV, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=[
                "opis_id", "name", "address", "city", "state", "price_per_gallon", "lat", "lon",
            ])
            w.writeheader()
            w.writerows(out_rows)

        self.stdout.write(self.style.SUCCESS(
            f"wrote {len(out_rows)} geocoded stations to {settings.STATIONS_GEOCODED_CSV} "
            f"({matched}/{total} = {matched / total:.1%} of fuel-price rows matched)"
        ))
