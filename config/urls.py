from django.contrib import admin
from django.urls import include, path

from router.views import benchmark_round_trips, benchmark_routes, index

urlpatterns = [
    path("", index),
    path("admin/", admin.site.urls),
    path("api/", include("router.urls")),
    path("data/benchmark_routes.json", benchmark_routes),
    path("data/benchmark_round_trips.json", benchmark_round_trips),
]
