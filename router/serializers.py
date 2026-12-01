from django.conf import settings
from rest_framework import serializers


class RouteRequestSerializer(serializers.Serializer):
    start = serializers.CharField(max_length=200, allow_blank=False)
    finish = serializers.CharField(max_length=200, allow_blank=False)
    starting_range_miles = serializers.FloatField(
        required=False,
        min_value=1.0,
        max_value=settings.DEFAULT_RANGE_MILES,
        error_messages={
            "min_value": "Starting range must be at least 1 mile.",
            "max_value": f"Starting range cannot exceed {settings.DEFAULT_RANGE_MILES:g} miles.",
        },
    )

    def validate_starting_range_miles(self, value):
        return value or settings.DEFAULT_RANGE_MILES

    def validate(self, attrs):
        attrs.setdefault("starting_range_miles", settings.DEFAULT_RANGE_MILES)
        return attrs
