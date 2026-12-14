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


def test_atomic_task_reorder(client, make_user):
    u = make_user("reordermaker")
    t1 = client.post("/api/tasks", headers=u["h"], json={"title": "First", "status": "todo"}).json()
    t2 = client.post("/api/tasks", headers=u["h"], json={"title": "Second", "status": "todo"}).json()
    t3 = client.post("/api/tasks", headers=u["h"], json={"title": "Third", "status": "todo"}).json()

    # Reorder [Third, First, Second] with sequential order_index values + move Second to review
    res = client.post(
        "/api/tasks/reorder",
        headers=u["h"],
        json={
            "items": [
                {"id": t3["id"], "status": "todo", "is_completed": False, "order_index": 0},
                {"id": t1["id"], "status": "todo", "is_completed": False, "order_index": 1},
                {"id": t2["id"], "status": "review", "is_completed": False, "order_index": 0},
            ]
        },
    )
    assert res.status_code == 200, res.text

    listed = client.get("/api/tasks", headers=u["h"]).json()
    todo_titles = [t["title"] for t in listed if t["status"] == "todo"]
    review_titles = [t["title"] for t in listed if t["status"] == "review"]
    assert todo_titles == ["Third", "First"]
    assert review_titles == ["Second"]

