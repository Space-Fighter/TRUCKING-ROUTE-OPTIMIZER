"""
Django settings for the Spotter AI fuel-optimal route assessment.
"""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.environ.get(
    "DJANGO_SECRET_KEY",
    "django-insecure-dev-only-key-change-in-production",
)

DEBUG = os.environ.get("DJANGO_DEBUG", "true").lower() == "true"

ALLOWED_HOSTS = [h.strip() for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "*").split(",") if h.strip()]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "corsheaders",
    "router",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STATICFILES_STORAGE = "whitenoise.storage.CompressedManifestStaticFilesStorage"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
}

# --- Spotter fuel-router settings -----------------------------------------

# Raw, un-geocoded fuel price data (as supplied by the assignment).
FUEL_PRICES_CSV = BASE_DIR / "fuel-prices-for-be-assessment.csv"

# Static, free US city/state -> lat/lon centroid lookup (derived from GeoNames'
# US populated-places dump). Used once, offline, by `manage.py build_station_index`.
US_CITY_CENTROIDS_CSV = BASE_DIR / "data" / "us_city_centroids.csv"

# Output of the one-time offline build: every fuel station with lat/lon filled
# in. Committed to the repo; loaded in-memory at process start. Render never
# regenerates this file.
STATIONS_GEOCODED_CSV = BASE_DIR / "data" / "stations_geocoded.csv"

# Corridor filter: a station is a candidate if within this many miles of the
# straight-line-segment route polyline.
CORRIDOR_WIDTH_MILES = 8.0

# Vehicle constants.
DEFAULT_RANGE_MILES = 500.0
MILES_PER_GALLON = 10.0
FUEL_RESERVE_MILES = float(os.environ.get("FUEL_RESERVE_MILES", "10"))

# CORS: the frontend is deployed as a separate static site on a different
# origin, so it needs explicit cross-origin access to this API.
CORS_ALLOWED_ORIGINS = [
    o.strip()
    for o in os.environ.get(
        "CORS_ALLOWED_ORIGINS",
        "https://trucking-route-optimizer.onrender.com,http://localhost:5173,http://127.0.0.1:5173",
    ).split(",")
    if o.strip()
]

# External services.
NOMINATIM_BASE_URL = os.environ.get("NOMINATIM_BASE_URL", "https://nominatim.openstreetmap.org")
OSRM_BASE_URL = os.environ.get("OSRM_BASE_URL", "https://router.project-osrm.org")
EXTERNAL_HTTP_TIMEOUT_SECONDS = 8

# Continental US bounding box (lat_min, lat_max, lon_min, lon_max), used to
# reject a geocoded start/finish that lands outside the US.
US_BBOX = (24.396308, 49.384358, -125.0, -66.93457)

# Dev-only cache for (start, finish) -> (geocode, route) responses, to avoid
# re-hitting Nominatim/OSRM on every manual re-test while iterating locally.
# Not a correctness requirement; safe to disable in production.
DEV_REQUEST_CACHE_ENABLED = os.environ.get("DEV_REQUEST_CACHE_ENABLED", str(DEBUG)).lower() == "true"
DEV_REQUEST_CACHE_PATH = BASE_DIR / "data" / ".dev_request_cache.json"
