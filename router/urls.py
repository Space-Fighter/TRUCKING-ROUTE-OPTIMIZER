from django.urls import path

from router.views import BaselineRouteView, BaselineTripView, RouteView, TripView

urlpatterns = [
    path("route/", RouteView.as_view(), name="route"),
    path("route/baseline/", BaselineRouteView.as_view(), name="route-baseline"),
    path("trip/", TripView.as_view(), name="trip"),
    path("trip/baseline/", BaselineTripView.as_view(), name="trip-baseline"),
]
