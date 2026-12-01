from django.test import Client


def test_round_trip_benchmark_snapshot_is_served_as_json():
    response = Client().get("/data/benchmark_round_trips.json")

    assert response.status_code == 200
    assert response["Content-Type"] == "application/json"
    response.close()
