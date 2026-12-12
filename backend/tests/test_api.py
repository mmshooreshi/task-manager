def test_health_check(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_register_login_me(client, make_user):
    admin = make_user("alice")
    assert admin["role"] == "admin"  # first user
    r = client.post("/api/auth/login", json={"username_or_email": "alice@example.com", "password": "Password123!"})
    assert r.status_code == 200
    me = client.get("/api/auth/me", headers=admin["h"]).json()
    assert me["username"] == "alice" and me["role"] == "admin"
    bob = make_user("bob")
    assert bob["role"] == "member"


def test_short_password_rejected(client):
    r = client.post("/api/auth/register", json={"email": "x@example.com", "username": "x", "password": "short"})
    assert r.status_code == 400


def test_tasks_crud_and_sync(client, make_user):
    u = make_user("taskuser")
    projects = client.get("/api/projects", headers=u["h"]).json()
    assert len(projects) >= 2
    inbox_id = projects[0]["id"]
    r = client.post("/api/tasks", headers=u["h"], json={
        "title": "Buy groceries", "priority": "high", "project_id": inbox_id, "due_date": "2026-12-01"})
    assert r.status_code == 201
    tid = r.json()["id"]
    r = client.post(f"/api/tasks/{tid}/toggle", headers=u["h"])
    assert r.json()["is_completed"] is True and r.json()["status"] == "done"
    r = client.post("/api/tasks/sync", headers=u["h"], json={
        "created_tasks": [{"title": "Offline Task 1", "priority": "urgent"}],
        "updated_tasks": [{"id": tid, "title": "Buy groceries and snacks"}],
        "deleted_task_ids": []})
    titles = [t["title"] for t in r.json()["tasks"]]
    assert "Offline Task 1" in titles and "Buy groceries and snacks" in titles
