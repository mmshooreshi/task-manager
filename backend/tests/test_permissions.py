def test_team_project_shared_and_assignees(client, make_user):
    admin = make_user("admin")
    bob = make_user("bob")
    carol = make_user("carol")
    team = client.post("/api/projects", headers=bob["h"], json={"name": "Shop", "visibility": "team"}).json()
    r = client.post("/api/tasks", headers=bob["h"], json={
        "title": "Print brackets", "project_id": team["id"], "assignee_ids": [carol["id"], bob["id"]]})
    assert r.status_code == 201
    task = r.json()
    assert task["assignee_ids"] == [carol["id"], bob["id"]]
    assert task["assignee_id"] == carol["id"]
    # carol sees and can edit tasks in a team project
    carol_tasks = client.get("/api/tasks", headers=carol["h"]).json()
    assert any(t["id"] == task["id"] and t["can_edit"] for t in carol_tasks)
    mine = client.get("/api/tasks?view=mine", headers=carol["h"]).json()
    assert [t["id"] for t in mine] == [task["id"]]


def test_private_project_hidden(client, make_user):
    admin = make_user("admin")
    bob = make_user("bob")
    carol = make_user("carol")
    p = client.post("/api/projects", headers=bob["h"], json={"name": "Secret", "visibility": "private"}).json()
    t = client.post("/api/tasks", headers=bob["h"], json={"title": "hidden", "project_id": p["id"]}).json()
    assert all(x["id"] != p["id"] for x in client.get("/api/projects", headers=carol["h"]).json())
    assert client.get(f"/api/tasks/{t['id']}", headers=carol["h"]).status_code == 404
    assert client.put(f"/api/tasks/{t['id']}", headers=carol["h"], json={"title": "x"}).status_code == 404
    # admin sees everything
    assert client.get(f"/api/tasks/{t['id']}", headers=admin["h"]).status_code == 200
    # add carol as viewer: can read + comment, not edit
    r = client.put(f"/api/projects/{p['id']}/members", headers=bob["h"], json={"user_id": carol["id"], "role": "viewer"})
    assert r.status_code == 200
    got = client.get(f"/api/tasks/{t['id']}", headers=carol["h"]).json()
    assert got["can_edit"] is False
    assert client.put(f"/api/tasks/{t['id']}", headers=carol["h"], json={"title": "x"}).status_code == 403
    assert client.post(f"/api/tasks/{t['id']}/comments", headers=carol["h"], json={"text": "nice"}).status_code == 200
    # non-owner can't manage members
    assert client.put(f"/api/projects/{p['id']}/members", headers=carol["h"],
                      json={"user_id": carol["id"], "role": "owner"}).status_code == 403


def test_workspace_viewer_is_read_only(client, make_user):
    admin = make_user("admin")
    v = make_user("viewer1")
    client.patch(f"/api/admin/users/{v['id']}", headers=admin["h"], json={"role": "viewer"})
    team = client.get("/api/projects", headers=admin["h"]).json()[0]
    assert client.post("/api/projects", headers=v["h"], json={"name": "nope"}).status_code == 403
    assert client.post("/api/tasks", headers=v["h"], json={"title": "nope", "project_id": team["id"]}).status_code == 403
    t = client.post("/api/tasks", headers=admin["h"], json={"title": "ok", "project_id": team["id"]}).json()
    assert client.put(f"/api/tasks/{t['id']}", headers=v["h"], json={"title": "x"}).status_code == 403
    # sync silently skips forbidden changes
    r = client.post("/api/tasks/sync", headers=v["h"], json={"updated_tasks": [{"id": t["id"], "title": "hacked"}],
                                                          "deleted_task_ids": [t["id"]]})
    assert any(x["title"] == "ok" for x in r.json()["tasks"])


def test_personal_task_visible_to_assignee_only(client, make_user):
    make_user("admin")
    bob = make_user("bob")
    carol = make_user("carol")
    dan = make_user("dan")
    t = client.post("/api/tasks", headers=bob["h"], json={"title": "personal", "assignee_ids": [carol["id"]]}).json()
    assert client.get(f"/api/tasks/{t['id']}", headers=carol["h"]).status_code == 200
    assert client.get(f"/api/tasks/{t['id']}", headers=dan["h"]).status_code == 404
