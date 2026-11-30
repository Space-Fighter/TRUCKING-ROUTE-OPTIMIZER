from django.urls import path

from router.views import BaselineRouteView, RouteView

urlpatterns = [
    path("route/", RouteView.as_view(), name="route"),
    path("route/baseline/", BaselineRouteView.as_view(), name="route-baseline"),
]
