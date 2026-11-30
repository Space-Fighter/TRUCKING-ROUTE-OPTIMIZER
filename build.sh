#!/usr/bin/env bash
# Render build command. Installs deps, collects static files, runs migrations.
# Deliberately does NOT run build_station_index — the geocoded station CSV is
# committed to the repo (data/stations_geocoded.csv) and never regenerated here.
set -o errexit

pip install -r requirements.txt
python manage.py collectstatic --no-input
python manage.py migrate
