from django.urls import path

from router.views import RouteView

urlpatterns = [
    path("route/", RouteView.as_view(), name="route"),
]
