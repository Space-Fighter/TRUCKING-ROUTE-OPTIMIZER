from router.serializers import RouteRequestSerializer


def _serializer(starting_range_miles):
    data = {"start": "Chicago, IL", "finish": "Denver, CO"}
    if starting_range_miles is not ...:
        data["starting_range_miles"] = starting_range_miles
    return RouteRequestSerializer(data=data)


def test_starting_range_must_be_between_one_and_default_capacity():
    for value in (0, 800):
        serializer = _serializer(value)
        assert not serializer.is_valid()
        assert "starting_range_miles" in serializer.errors

    for value in (1, 500):
        serializer = _serializer(value)
        assert serializer.is_valid(), serializer.errors


def test_missing_starting_range_defaults_to_full_tank():
    serializer = _serializer(...)
    assert serializer.is_valid(), serializer.errors
    assert serializer.validated_data["starting_range_miles"] == 500.0
