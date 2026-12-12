def test_admin_only(client, make_user):
    make_user("admin")
    bob = make_user("bob")
    assert client.get("/api/admin/users", headers=bob["h"]).status_code == 403


def test_user_management(client, make_user):
    admin = make_user("admin")
    r = client.post("/api/admin/users", headers=admin["h"], json={
        "email": "new@example.com", "username": "newbie", "role": "viewer"})
    assert r.status_code == 201
    temp = r.json()["temporary_password"]
    uid = r.json()["user"]["id"]
    login = client.post("/api/auth/login", json={"username_or_email": "newbie", "password": temp})
    assert login.status_code == 200 and login.json()["user"]["role"] == "viewer"
    old_h = {"Authorization": f"Bearer {login.json()['access_token']}"}

    # reset password invalidates the old session
    r = client.post(f"/api/admin/users/{uid}/reset-password", headers=admin["h"])
    assert r.json()["temporary_password"]
    assert client.get("/api/auth/me", headers=old_h).status_code == 401

    # disable blocks login
    client.patch(f"/api/admin/users/{uid}", headers=admin["h"], json={"is_active": False})
    r = client.post("/api/auth/login", json={"username_or_email": "newbie", "password": r.json()["temporary_password"]})
    assert r.status_code == 403

    # can't demote the last admin
    r = client.patch(f"/api/admin/users/{admin['id']}", headers=admin["h"], json={"role": "member"})
    assert r.status_code == 400

    stats = client.get("/api/admin/stats", headers=admin["h"]).json()
    assert stats["users"] == 2
    audit = client.get("/api/admin/audit", headers=admin["h"]).json()
    assert any(a["action"] == "admin.password_reset" for a in audit)

    assert client.delete(f"/api/admin/users/{uid}", headers=admin["h"]).status_code == 204


def test_registration_toggle(client, make_user):
    admin = make_user("admin")
    assert client.get("/api/auth/config").json()["allow_registration"] is True
    client.put("/api/admin/settings", headers=admin["h"], json={"allow_registration": False})
    assert client.get("/api/auth/config").json()["allow_registration"] is False
    r = client.post("/api/auth/register", json={"email": "z@example.com", "username": "z", "password": "Password123!"})
    assert r.status_code == 403
