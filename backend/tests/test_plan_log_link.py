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
