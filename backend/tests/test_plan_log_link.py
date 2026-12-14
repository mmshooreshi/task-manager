def test_bidirectional_log_plan_link(client, make_user):
    u = make_user("maker")

    plan = client.post(
        "/api/hub/plan",
        json={"title": "Ramen Planter Pot", "group_name": "Home", "scheduled_date": "2026-12-14"},
        headers=u["h"],
    ).json()
    assert plan["status"] == "planned"

    # Log a failed first attempt linked to the planned item
    log1 = client.post(
        "/api/hub/logs",
        json={"title": "Ramen Planter Pot (Attempt 1)", "outcome": "failed", "plan_item_id": plan["id"]},
        headers=u["h"],
    ).json()
    assert log1["plan_item_id"] == plan["id"]

    # Plan item stays planned after a failure
    plans = client.get("/api/hub/plan", headers=u["h"]).json()
    assert plans[0]["status"] == "planned"

    # Log a second successful print -> marks plan item as printed automatically!
    log2 = client.post(
        "/api/hub/logs",
        json={"title": "Ramen Planter Pot", "outcome": "success", "plan_item_id": plan["id"]},
        headers=u["h"],
    ).json()
    assert log2["plan_item_id"] == plan["id"]

    plans_after = client.get("/api/hub/plan", headers=u["h"]).json()
    assert plans_after[0]["status"] == "printed"

    # Filter logs by plan_item_id returns both runs
    linked = client.get(f"/api/hub/logs?plan_item_id={plan['id']}", headers=u["h"]).json()
    assert len(linked) == 2

    # Deleting the planned item cleanly unlinks logs instead of leaving stale IDs
    del_res = client.delete(f"/api/hub/plan/{plan['id']}", headers=u["h"])
    assert del_res.status_code == 204
    remaining_logs = client.get("/api/hub/logs", headers=u["h"]).json()
    assert all(l["plan_item_id"] is None for l in remaining_logs)


def test_bulk_link_multiple_plates_and_delta_logs(client, make_user):
    u = make_user("maker2")

    plan = client.post(
        "/api/hub/plan",
        json={"title": "Modular Storage Box (4 plates)", "group_name": "Workshop"},
        headers=u["h"],
    ).json()

    plate_ids = []
    for n in (1, 2, 3):
        res = client.post(
            "/api/hub/logs",
            json={"title": f"Modular Storage Box - Plate {n}", "outcome": "success"},
            headers=u["h"],
        )
        assert res.status_code == 201
        plate_ids.append(res.json()["id"])

    # Baseline delta cursor before bulk link
    d0 = client.get("/api/hub/logs/delta", headers=u["h"])
    assert d0.status_code == 200
    assert len(d0.json()["ids"]) == 3
    cursor = d0.json()["server_time"]

    # Bulk-link all 3 plates at once to the single planned item
    bulk = client.post(
        "/api/hub/logs/bulk-link",
        json={"log_ids": plate_ids, "plan_item_id": plan["id"]},
        headers=u["h"],
    )
    assert bulk.status_code == 200
    assert len(bulk.json()) == 3
    assert all(row["plan_item_id"] == plan["id"] for row in bulk.json())

    # Plan item transitions to printed
    plans = client.get("/api/hub/plan", headers=u["h"]).json()
    assert plans[0]["status"] == "printed"

    # Delta returns the updated items cleanly
    d1 = client.get(f"/api/hub/logs/delta?since={cursor}", headers=u["h"]).json()
    assert len(d1["items"]) == 3
    assert set(d1["ids"]) == set(plate_ids)


def test_bambu_full_backfill_once_then_incremental_sync(client, make_user, monkeypatch):
    from app.core import bambu_cloud

    admin = make_user("admin")
    p = client.post(
        "/api/hub/printers",
        headers=admin["h"],
        json={
            "name": "P2S",
            "connection_mode": "cloud",
            "cloud_region": "global",
            "serial": "22E8BJ661902095",
            "cloud_user_id": "597502006",
            "cloud_token": "tok-xyz",
            "connect_enabled": False,
        },
    ).json()
    assert p["backfill_complete"] is False

    # Simulate 65 tasks split across 2 pages (50 + 15) on initial full backfill
    all_tasks = [
        {
            "id": 1000 + i,
            "title": f"Historical Print #{i}",
            "status": 2,
            "weight": 10.0,
            "costTime": 1800,
            "startTime": f"2026-12-01T{i % 24:02d}:00:00Z",
            "endTime": f"2026-12-01T{i % 24:02d}:30:00Z",
        }
        for i in range(65)
    ]

    offsets_called = []

    def fake_fetch(token, region="global", device_id=None, limit=50, offset=0):
        offsets_called.append(offset)
        return all_tasks[offset : offset + limit]

    monkeypatch.setattr(bambu_cloud, "fetch_tasks", fake_fetch)

    # First sync automatically paginates through all pages (offset=0 and offset=50)
    s1 = client.post("/api/hub/logs/sync", headers=admin["h"]).json()
    assert s1["created"] == 65
    assert offsets_called == [0, 50]
    assert s1["results"][0]["full"] is True

    printers = client.get("/api/hub/printers", headers=admin["h"]).json()
    assert printers[0]["backfill_complete"] is True

    # Second incremental sync fetches ONLY page 0 (does NOT re-fetch page 1!)
    offsets_called.clear()
    s2 = client.post("/api/hub/logs/sync", headers=admin["h"]).json()
    assert offsets_called == [0]
    assert s2["created"] == 0
    assert s2["skipped"] == 50
    assert s2["results"][0]["full"] is False

