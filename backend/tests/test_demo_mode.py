"""Tests for Demo Mode vs Real Mode data isolation and starter-item migration."""


def test_demo_mode_isolation_and_move_existing(client, make_user):
    admin = make_user("admin")
    h = admin["h"]

    # Create a starter task, spool, and plan item in initial mode (Real Mode = off by default)
    r = client.post("/api/tasks", json={"title": "Starter Task"}, headers=h)
    assert r.status_code == 201
    r = client.post("/api/hub/filaments", json={"name": "Starter Spool", "material": "PLA"}, headers=h)
    assert r.status_code == 201
    r = client.post("/api/hub/plan", json={"title": "Starter Print"}, headers=h)
    assert r.status_code == 201

    # Move existing starter items into Demo Mode so Real Mode starts from zero
    r = client.post("/api/admin/demo/move-existing", headers=h)
    assert r.status_code == 200
    body = r.json()
    assert body["demo_mode"] is False
    assert body["moved"]["tasks"] == 1
    assert body["moved"]["filaments"] == 1
    assert body["moved"]["plan_items"] == 1

    # In Real Mode, everything starts clean at zero
    assert client.get("/api/tasks", headers=h).json() == []
    assert client.get("/api/projects", headers=h).json() == []
    assert client.get("/api/hub/filaments", headers=h).json() == []
    assert client.get("/api/hub/plan", headers=h).json() == []

    # Create a real task in Real Mode
    r = client.post("/api/tasks", json={"title": "Real Production Task"}, headers=h)
    assert r.status_code == 201
    assert len(client.get("/api/tasks", headers=h).json()) == 1

    # Toggle Demo Mode ON -> shows Demo items, hides Real items
    r = client.post("/api/admin/demo/toggle", json={"enabled": True, "seed_if_empty": True}, headers=h)
    assert r.status_code == 200
    assert r.json()["demo_mode"] is True
    assert client.get("/api/auth/config").json()["demo_mode"] is True

    demo_tasks = client.get("/api/tasks", headers=h).json()
    assert [t["title"] for t in demo_tasks] == ["Starter Task"]
    assert len(client.get("/api/hub/filaments", headers=h).json()) == 1
    assert len(client.get("/api/hub/plan", headers=h).json()) == 1

    # Toggle Demo Mode OFF -> back to Real Mode with only Real Production Task
    r = client.post("/api/admin/demo/toggle", json={"enabled": False}, headers=h)
    assert r.status_code == 200
    assert r.json()["demo_mode"] is False
    real_tasks = client.get("/api/tasks", headers=h).json()
    assert [t["title"] for t in real_tasks] == ["Real Production Task"]

    # Clear demo data -> removes demo items without touching Real Mode
    r = client.delete("/api/admin/demo", headers=h)
    assert r.status_code == 200
    assert r.json()["deleted"]["tasks"] == 1
    assert [t["title"] for t in client.get("/api/tasks", headers=h).json()] == ["Real Production Task"]
