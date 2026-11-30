from django.conf import settings
from rest_framework import serializers


class RouteRequestSerializer(serializers.Serializer):
    start = serializers.CharField(max_length=200, allow_blank=False)
    finish = serializers.CharField(max_length=200, allow_blank=False)
    starting_range_miles = serializers.FloatField(required=False, min_value=1.0)

    def validate_starting_range_miles(self, value):
        return value or settings.DEFAULT_RANGE_MILES

    def validate(self, attrs):
        attrs.setdefault("starting_range_miles", settings.DEFAULT_RANGE_MILES)
        return attrs
