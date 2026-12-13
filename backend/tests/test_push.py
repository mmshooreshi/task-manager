import json
from app.core import push_service


def test_push_subscription_lifecycle_and_prefs(client, make_user):
    push_service._cached_vapid = None
    user_a = make_user("alice")

    r = client.get("/api/push/vapid-key", headers=user_a["h"])
    assert r.status_code == 200
    pub = r.json()["public_key"]
    assert len(pub) >= 80
    # Same stable key on subsequent calls
    assert client.get("/api/push/vapid-key", headers=user_a["h"]).json()["public_key"] == pub

    sub_payload = {
        "endpoint": "https://fcm.googleapis.com/fcm/send/test-device-1",
        "keys": {"p256dh": "BTestKey123", "auth": "TestAuth123"},
        "notify_print_events": True,
        "notify_every_layer": False,
        "notify_tasks": True,
    }
    res = client.post("/api/push/subscribe", json=sub_payload, headers=user_a["h"])
    assert res.status_code == 200
    assert res.json()["notify_every_layer"] is False

    # Enable per-layer testing notifications
    upd = client.patch(
        "/api/push/preferences",
        json={"endpoint": sub_payload["endpoint"], "notify_every_layer": True},
        headers=user_a["h"],
    )
    assert upd.status_code == 200
    assert upd.json()["updated"] == 1

    subs = client.get("/api/push/subscriptions", headers=user_a["h"]).json()
    assert len(subs) == 1
    assert subs[0]["notify_every_layer"] is True

    unsub = client.post(
        "/api/push/unsubscribe",
        json={"endpoint": sub_payload["endpoint"]},
        headers=user_a["h"],
    )
    assert unsub.status_code == 200
    assert client.get("/api/push/subscriptions", headers=user_a["h"]).json() == []


def test_push_test_and_layer_notifications(client, make_user, monkeypatch):
    push_service._cached_vapid = None
    user_a = make_user("alice")
    sent_calls = []

    def fake_webpush(subscription_info, data, vapid_private_key, vapid_claims, ttl=120):
        sent_calls.append({"endpoint": subscription_info["endpoint"], "payload": json.loads(data)})

    monkeypatch.setattr(push_service, "webpush", fake_webpush)

    client.post(
        "/api/push/subscribe",
        json={
            "endpoint": "https://push.example/device-2",
            "keys": {"p256dh": "BTestKey", "auth": "TestAuth"},
            "notify_print_events": True,
            "notify_every_layer": True,
            "notify_tasks": True,
        },
        headers=user_a["h"],
    )

    r1 = client.post("/api/push/test", headers=user_a["h"])
    assert r1.status_code == 200
    assert r1.json()["sent"] == 1

    r2 = client.post("/api/push/test-layer", headers=user_a["h"])
    assert r2.status_code == 200
    assert r2.json()["sent"] == 1
    assert "Layer" in sent_calls[-1]["payload"]["title"]


def test_printer_telemetry_per_layer_triggers(monkeypatch):
    dispatched = []

    def fake_async(payload, **kwargs):
        dispatched.append((payload, kwargs))

    monkeypatch.setattr(push_service, "dispatch_push_async", fake_async)

    # Clear tracking state for printer 999
    with push_service._printer_track_lock:
        push_service._printer_last_state.pop(999, None)
        push_service._printer_last_layer.pop(999, None)
        push_service._printer_last_job.pop(999, None)

    # First idle snapshot sets baseline
    push_service.notify_printer_telemetry(999, "P2S", {"gcode_state": "IDLE"})
    assert dispatched == []

    # Transition to RUNNING layer 1 -> print start event
    push_service.notify_printer_telemetry(
        999, "P2S", {"gcode_state": "RUNNING", "subtask_name": "Benchy", "layer_num": 1, "total_layer_num": 50, "mc_percent": 2}
    )
    assert any("Print Started" in p["title"] for p, _ in dispatched)

    dispatched.clear()
    # Same layer -> no duplicate layer push
    push_service.notify_printer_telemetry(
        999, "P2S", {"gcode_state": "RUNNING", "subtask_name": "Benchy", "layer_num": 1, "total_layer_num": 50, "mc_percent": 2}
    )
    assert dispatched == []

    # Layer increments to 2 -> triggers per-layer notification!
    push_service.notify_printer_telemetry(
        999, "P2S", {"gcode_state": "RUNNING", "subtask_name": "Benchy", "layer_num": 2, "total_layer_num": 50, "mc_percent": 4, "nozzle_temper": 220}
    )
    assert len(dispatched) == 1
    payload, opts = dispatched[0]
    assert "Layer 2/50" in payload["title"]
    assert opts.get("require_every_layer") is True

    # Finish triggers print complete
    dispatched.clear()
    push_service.notify_printer_telemetry(
        999, "P2S", {"gcode_state": "FINISH", "subtask_name": "Benchy", "layer_num": 50, "total_layer_num": 50, "mc_percent": 100}
    )
    assert len(dispatched) == 1
    assert "Print Complete" in dispatched[0][0]["title"]
