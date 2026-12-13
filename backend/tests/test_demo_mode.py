"""Tests for Demo Mode vs Real Mode data isolation and starter-item migration."""


def test_demo_mode_isolation_and_move_existing(client, make_user):
    admin = make_user("admin")
    h = admin["h"]

    # Default initial mode is Demo Mode (demo_mode=True)
    assert client.get("/api/auth/config").json()["demo_mode"] is True

    # Create a starter task, spool, and plan item in Demo Mode
    r = client.post("/api/tasks", json={"title": "Starter Task"}, headers=h)
    assert r.status_code == 201
    r = client.post("/api/hub/filaments", json={"name": "Starter Spool", "material": "PLA"}, headers=h)
    assert r.status_code == 201
    r = client.post("/api/hub/plan", json={"title": "Starter Print"}, headers=h)
    assert r.status_code == 201

    # Switch to Real Mode -> everything starts clean at zero
    r = client.post("/api/admin/demo/toggle", json={"enabled": False}, headers=h)
    assert r.status_code == 200
    assert r.json()["demo_mode"] is False
    assert client.get("/api/auth/config").json()["demo_mode"] is False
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

    # Move existing Real item into Demo also works cleanly
    r = client.post("/api/admin/demo/move-existing", headers=h)
    assert r.status_code == 200
    assert r.json()["moved"]["tasks"] == 1
    assert client.get("/api/tasks", headers=h).json() == []

    # Clear demo data -> removes demo items cleanly
    r = client.delete("/api/admin/demo", headers=h)
    assert r.status_code == 200
    assert r.json()["deleted"]["tasks"] == 2


def test_audit_trace_and_active_print_dedupe(client, make_user):
    from app.core.print_recorder import dedupe_active_logs
    from app.database import get_session
    from app.hub_models import PrintLog, Printer
    from app.main import app

    admin = make_user("admin")
    h = admin["h"]

    # Create and update a task -> AuditLog records full trace
    t = client.post("/api/tasks", json={"title": "Traceable Task"}, headers=h).json()
    client.put(f"/api/tasks/{t['id']}", json={"status": "in_progress", "priority": "high"}, headers=h)

    task_trace = client.get("/api/admin/audit?prefix=task.", headers=h).json()
    assert any(e["action"] == "task.create" for e in task_trace)
    upd = next(e for e in task_trace if e["action"] == "task.update")
    assert "status: todo -> in_progress" in (upd["detail"] or "")

    # Duplicate in_progress PrintLogs for same printer get merged cleanly
    gen = app.dependency_overrides[get_session]()
    session = next(gen)
    try:
        p = Printer(name="P2S")
        session.add(p)
        session.commit()
        session.refresh(p)
        l1 = PrintLog(title="Live print", printer_id=p.id, outcome="in_progress", source="bambu_mqtt", external_job_id="subtask:111")
        l2 = PrintLog(title="Articulated Octopus", printer_id=p.id, outcome="in_progress", source="bambu_cloud", external_job_id="cloud:222", cover_url="https://example.com/c.png")
        session.add(l1)
        session.add(l2)
        session.commit()
        removed = dedupe_active_logs(session, p.id)
        assert removed == 1
    finally:
        gen.close()

    logs = client.get("/api/hub/logs", headers=h).json()
    active = [l for l in logs if l["outcome"] == "in_progress"]
    assert len(active) == 1
    assert active[0]["title"] == "Articulated Octopus"
