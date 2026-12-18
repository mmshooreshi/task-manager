import io
import zipfile


def test_profiles_procedures_logs(client, make_user):
    admin = make_user("admin")
    bob = make_user("bob")
    viewer = make_user("vee")
    client.patch(f"/api/admin/users/{viewer['id']}", headers=admin["h"], json={"role": "viewer"})

    r = client.post("/api/hub/profiles", headers=bob["h"], json={
        "name": "PETG HF black", "kind": "filament", "material": "PETG",
        "settings": {"nozzle_temp": 245, "flow_ratio": 0.97}})
    assert r.status_code == 201
    pid = r.json()["id"]
    assert r.json()["settings"]["flow_ratio"] == 0.97
    assert client.post("/api/hub/profiles", headers=viewer["h"], json={"name": "x"}).status_code == 403
    dup = client.post(f"/api/hub/profiles/{pid}/duplicate", headers=bob["h"]).json()
    assert dup["name"].endswith("(copy)")

    r = client.post("/api/hub/procedures", headers=bob["h"], json={
        "title": "Flow calibration", "category": "calibration", "body": "1. Print the test"})
    proc = r.json()
    assert proc["revision"] == 1 and len(proc["revisions"]) == 1
    r = client.put(f"/api/hub/procedures/{proc['id']}", headers=admin["h"], json={"body": "1. Print the test\n2. Pick best"})
    assert r.json()["revision"] == 2 and len(r.json()["revisions"]) == 2
    old = client.get(f"/api/hub/procedures/{proc['id']}/revisions/1", headers=bob["h"]).json()
    assert old["body"] == "1. Print the test"

    r = client.post("/api/hub/logs", headers=bob["h"], json={
        "title": "Clips batch", "outcome": "failed", "filament_g": 42.5, "duration_min": 95,
        "filament_profile_id": pid, "lessons": "Dry the spool first"})
    assert r.status_code == 201 and r.json()["printed_on"]
    assert client.post("/api/hub/logs", headers=bob["h"], json={"title": "x", "outcome": "meh"}).status_code == 400
    s = client.get("/api/hub/summary", headers=viewer["h"]).json()
    assert s["logs"] == 1 and s["success_rate"] == 0 and s["filament_g"] == 42.5

    # only author/admin can delete
    assert client.delete(f"/api/hub/procedures/{proc['id']}", headers=viewer["h"]).status_code == 403
    assert client.delete(f"/api/hub/procedures/{proc['id']}", headers=bob["h"]).status_code == 204


def test_printer_config_hides_access_code(client, make_user):
    admin = make_user("admin")
    bob = make_user("bob")
    assert client.post("/api/hub/printers", headers=bob["h"], json={"name": "P2S"}).status_code == 403
    r = client.post("/api/hub/printers", headers=admin["h"], json={
        "name": "P2S", "host": "192.0.2.10", "serial": "ABC", "access_code": "12345678", "connect_enabled": False})
    assert r.status_code == 201
    p = r.json()
    assert "access_code" not in p and p["has_access_code"] is True
    listed = client.get("/api/hub/printers", headers=bob["h"]).json()[0]
    assert "access_code" not in listed and "host" not in listed
    st = client.get(f"/api/hub/printers/{p['id']}/status", headers=bob["h"]).json()
    assert st["enabled"] is False


def _three_mf_with_thumb() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("3D/3dmodel.model", "<model/>")
        z.writestr("Metadata/plate_1.png", b"\x89PNG\r\n\x1a\nfake")
    return buf.getvalue()


def test_library_versions_links_and_media(client, make_user):
    make_user("admin")
    bob = make_user("bob")
    carol = make_user("carol")
    stl = b"solid x\nendsolid x\n"
    r = client.post("/api/library/files", headers=bob["h"], data={"folder": "shop/clips", "tags": "petg"},
                    files={"file": ("clip.stl", stl, "model/stl")})
    assert r.status_code == 201, r.text
    f = r.json()
    assert f["kind"] == "stl" and f["name"] == "clip" and f["current"]["version"] == 1
    fid = f["id"]

    # same bytes again is refused, new bytes make v2
    assert client.post(f"/api/library/files/{fid}/versions", headers=bob["h"],
                       files={"file": ("clip.stl", stl)}).status_code == 409
    r = client.post(f"/api/library/files/{fid}/versions", headers=bob["h"], data={"note": "thicker"},
                    files={"file": ("clip.stl", stl + b" ")})
    assert r.json()["current"]["version"] == 2 and len(r.json()["versions"]) == 2
    v1 = [v for v in r.json()["versions"] if v["version"] == 1][0]["id"]
    r = client.post(f"/api/library/files/{fid}/versions/{v1}/restore", headers=bob["h"])
    assert r.json()["current"]["version"] == 1

    # media token required for downloads
    vid = r.json()["current"]["id"]
    assert client.get(f"/api/library/versions/{vid}/download").status_code == 422
    tok = client.get("/api/library/media-token", headers=carol["h"]).json()["token"]
    d = client.get(f"/api/library/versions/{vid}/download?token={tok}")
    assert d.status_code == 200 and d.content == stl
    access = carol["h"]["Authorization"].split()[1]
    assert client.get(f"/api/library/versions/{vid}/download?token={access}").status_code == 401

    # 3MF thumbnails are extracted automatically
    r = client.post("/api/library/files", headers=bob["h"], files={"file": ("plate.3mf", _three_mf_with_thumb())})
    assert r.json()["current"]["has_thumb"] is True

    # link to a task
    projects = client.get("/api/projects", headers=bob["h"]).json()
    task = client.post("/api/tasks", headers=bob["h"], json={"title": "Print clips", "project_id": projects[0]["id"]}).json()
    assert client.post(f"/api/library/files/{fid}/links", headers=bob["h"],
                       json={"target_type": "task", "target_id": task["id"]}).status_code == 201
    linked = client.get(f"/api/library/linked?target_type=task&target_id={task['id']}", headers=carol["h"]).json()
    assert [x["id"] for x in linked] == [fid]
    detail = client.get(f"/api/library/files/{fid}", headers=carol["h"]).json()
    assert detail["links"][0]["label"] == "Print clips"

    assert client.delete(f"/api/library/files/{fid}", headers=carol["h"]).status_code == 403
    assert client.delete(f"/api/library/files/{fid}", headers=bob["h"]).status_code == 204


def test_printer_report_summary_merges_partial_updates():
    from app.core.printer_link import _deep_merge, summarize
    state = {}
    _deep_merge(state, {"print": {"gcode_state": "RUNNING", "mc_percent": 10, "nozzle_temper": 220.5,
                                  "ams": {"ams": [{"id": "0", "tray": [
                                      {"id": "0", "tray_type": "PLA", "tray_color": "FF8800FF", "remain": 60},
                                      {"id": "1"}]}]}}})
    _deep_merge(state, {"print": {"mc_percent": 42, "layer_num": 30}})
    s = summarize(state)
    assert s["gcode_state"] == "RUNNING" and s["mc_percent"] == 42 and s["layer_num"] == 30
    assert s["ams"] == [{"unit": "0", "slot": "0", "type": "PLA", "name": "PLA", "color": "#FF8800", "remain": 60}]


def test_create_with_files_returns_full_object(client, make_user):
    bob = make_user("bob")
    f = client.post("/api/library/files", headers=bob["h"], data={"name": "Bracket", "link_url": "https://example.com/bracket"}).json()
    r = client.post("/api/hub/logs", headers=bob["h"], json={"title": "Bracket v1", "file_ids": [f["id"]]})
    assert r.status_code == 201
    assert r.json()["id"] and r.json()["title"] == "Bracket v1" and [x["id"] for x in r.json()["files"]] == [f["id"]]
    r = client.post("/api/hub/procedures", headers=bob["h"], json={"title": "How-to", "file_ids": [f["id"]]})
    assert r.json()["id"] and r.json()["title"] == "How-to"


def test_printer_cloud_config_hides_token_and_extracts_uid(client, make_user):
    import base64, json as _json
    admin = make_user("admin")
    bob = make_user("bob")
    # Build a fake JWT containing username "u_987654321"
    hdr = base64.urlsafe_b64encode(b'{"alg":"HS256"}').rstrip(b"=").decode()
    pay = base64.urlsafe_b64encode(_json.dumps({"username": "u_987654321"}).encode()).rstrip(b"=").decode()
    fake_jwt = f"{hdr}.{pay}.sig"

    r = client.post("/api/hub/printers", headers=admin["h"], json={
        "name": "P2S Cloud",
        "connection_mode": "cloud",
        "cloud_region": "global",
        "serial": "22E8BJ661902095",
        "cloud_token": fake_jwt,
        "connect_enabled": False,
    })
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["connection_mode"] == "cloud"
    assert p["has_cloud_token"] is True
    assert p["cloud_user_id"] == "987654321"
    assert "cloud_token" not in p

    listed = client.get("/api/hub/printers", headers=bob["h"]).json()[0]
    assert "cloud_token" not in listed
    assert "cloud_user_id" not in listed
    assert listed["has_cloud_token"] is True


def test_bambu_cloud_login_verify_code_and_ok(client, make_user, monkeypatch):
    from app.core import bambu_cloud
    admin = make_user("admin")
    bob = make_user("bob")

    # Non-admin forbidden
    assert client.post("/api/hub/printers/bambu-login", headers=bob["h"],
                       json={"email": "a@b.com", "password": "pw"}).status_code == 403

    calls = []
    def fake_http(method, url, payload=None, token=None, timeout=15):
        calls.append((method, url, payload))
        if url.endswith("/user/login") and not (payload or {}).get("code"):
            return {"accessToken": "", "loginType": "verifyCode"}
        if url.endswith("/sendemail/code"):
            return {"message": "ok"}
        if url.endswith("/user/login") and (payload or {}).get("code") == "123456":
            return {"accessToken": "tok-abc"}
        if url.endswith("/my/preference"):
            return {"uid": 5551234}
        if url.endswith("/user/bind"):
            return {"devices": [{"dev_id": "22E8BJ661902095", "name": "My P2S", "dev_product_name": "P2S"}]}
        return {}

    monkeypatch.setattr(bambu_cloud, "_http_json", fake_http)

    # Step 1 triggers verify_code
    r1 = client.post("/api/hub/printers/bambu-login", headers=admin["h"],
                     json={"email": "user@example.com", "password": "secret"})
    assert r1.status_code == 200, r1.text
    assert r1.json()["status"] == "verify_code"
    assert any(u.endswith("/sendemail/code") for _, u, _ in calls)

    # Step 2 with code returns token, user_id, and bound devices
    r2 = client.post("/api/hub/printers/bambu-login", headers=admin["h"],
                     json={"email": "user@example.com", "password": "secret", "code": "123456"})
    assert r2.status_code == 200, r2.text
    body = r2.json()
    assert body["status"] == "ok"
    assert body["token"] == "tok-abc"
    assert body["user_id"] == "5551234"
    assert body["devices"] == [{"serial": "22E8BJ661902095", "name": "My P2S", "model": "P2S"}]


def test_sync_bambu_history_and_clear_manual(client, make_user, monkeypatch):
    from app.core import bambu_cloud
    admin = make_user("admin")
    # Seed a manual log
    m = client.post("/api/hub/logs", headers=admin["h"], json={"title": "Seeded Demo Print", "outcome": "success"})
    assert m.status_code == 201

    # Add a cloud printer
    p = client.post("/api/hub/printers", headers=admin["h"], json={
        "name": "P2S", "connection_mode": "cloud", "cloud_region": "global",
        "serial": "22E8BJ661902095", "cloud_user_id": "597502006", "cloud_token": "tok-xyz",
        "connect_enabled": False,
    })
    assert p.status_code == 201

    fake_tasks = [{
        "id": 998877,
        "title": "11h Planter Print",
        "cover": "https://example.com/cover.png",
        "status": 2,
        "weight": 215.4,
        "costTime": 39600,
        "startTime": "2026-12-13T05:00:00Z",
        "endTime": "2026-12-13T16:00:00Z",
        "bedType": "textured_plate",
        "amsDetailMapping": [{"filamentType": "PLA"}],
    }]
    monkeypatch.setattr(bambu_cloud, "fetch_tasks", lambda **kw: fake_tasks)

    # First sync creates 1, second sync updates 1 (no duplicate)
    s1 = client.post("/api/hub/logs/sync", headers=admin["h"])
    assert s1.status_code == 200, s1.text
    assert s1.json()["created"] == 1 and s1.json()["updated"] == 0
    s2 = client.post("/api/hub/logs/sync", headers=admin["h"])
    assert s2.json()["created"] == 0 and s2.json()["updated"] == 1

    # Clear manual removes only the seeded manual log
    clr = client.delete("/api/hub/logs/manual", headers=admin["h"])
    assert clr.status_code == 200 and clr.json()["deleted"] == 1

    logs = client.get("/api/hub/logs", headers=admin["h"]).json()
    assert len(logs) == 1
    log = logs[0]
    assert log["title"] == "11h Planter Print"
    assert log["source"] == "bambu_cloud"
    assert log["cover_url"] == "https://example.com/cover.png"
    assert log["filament_g"] == 215.4
    assert log["duration_min"] == 660
    assert log["material"] == "PLA"
    assert log["has_raw_cloud"] is True
    assert log["raw_cloud"]["cloud_task"]["id"] == 998877


def test_new_mqtt_print_closes_stale_in_progress_and_cloud_duration_uses_cost_time(client, make_user, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from sqlmodel import Session
    from app.core import bambu_cloud, print_recorder
    from app.hub_models import PrintLog
    from conftest import test_engine

    admin = make_user("admin")
    p = client.post("/api/hub/printers", headers=admin["h"], json={
        "name": "P2S", "connection_mode": "cloud", "cloud_region": "global",
        "serial": "22E8BJ661902095", "cloud_user_id": "597502006", "cloud_token": "tok-xyz",
        "connect_enabled": False,
    }).json()
    pid = p["id"]

    # Simulate an older print stuck in_progress for the same printer
    with Session(test_engine) as s:
        s.add(PrintLog(
            title="Planter1(10)_plate_1",
            printer_id=pid,
            outcome="in_progress",
            source="bambu_mqtt",
            external_job_id="mqtt:22E8BJ661902095:Planter1(10)_plate_1",
            started_at=datetime.now(timezone.utc) - timedelta(hours=14),
        ))
        s.commit()

    # Reset throttle state and report a brand-new active print via MQTT
    monkeypatch.setattr(print_recorder, "engine", test_engine)
    print_recorder._last_state.clear()
    print_recorder._last_job_key.clear()
    print_recorder._last_write_ts.clear()
    print_recorder.record_mqtt_snapshot(pid, "22E8BJ661902095", {
        "print": {
            "gcode_state": "RUNNING",
            "subtask_name": "OrthoSVGCutters.gcode.3mf",
            "mc_percent": 46,
            "layer_num": 12,
            "total_layer_num": 42,
        }
    })

    # Cloud sync arrives with status=2, short 1m start/end wall diff, and costTime=813 min (48780s)
    cloud_start = (datetime.now(timezone.utc) - timedelta(hours=14)).strftime("%Y-%m-%dT%H:%M:%SZ")
    cloud_end = (datetime.now(timezone.utc) - timedelta(hours=13, minutes=59)).strftime("%Y-%m-%dT%H:%M:%SZ")
    monkeypatch.setattr(bambu_cloud, "fetch_tasks", lambda **kw: [{
        "id": 771122,
        "title": "Planter1(10)_plate_1",
        "status": 2,
        "weight": 136.9,
        "costTime": 48780,
        "startTime": cloud_start,
        "endTime": cloud_end,
        "amsDetailMapping": [{"filamentType": "PLA"}],
    }])
    client.post("/api/hub/logs/sync", headers=admin["h"])

    logs = client.get("/api/hub/logs", headers=admin["h"]).json()
    by_title = {row["title"]: row for row in logs}
    assert "OrthoSVGCutters" in by_title
    assert by_title["OrthoSVGCutters"]["outcome"] == "in_progress"
    assert by_title["Planter1(10)_plate_1"]["outcome"] == "success"
    assert by_title["Planter1(10)_plate_1"]["duration_min"] == 813
    assert len([row for row in logs if row["title"] == "Planter1(10)_plate_1"]) == 1

    # Printer status reports sync_health and /retrigger runs MQTT + cloud sync cleanly
    st_res = client.get(f"/api/hub/printers/{pid}/status", headers=admin["h"])
    assert st_res.status_code == 200
    assert st_res.json()["sync_health"]["active_log_count"] == 1

    ret_res = client.post(f"/api/hub/printers/{pid}/retrigger", headers=admin["h"])
    assert ret_res.status_code == 200
    assert "retrigger" in ret_res.json()
    assert ret_res.json()["retrigger"]["cloud"]["skipped"] == 1


def test_dedupe_duplicate_cloud_logs_preserves_plan_links(client, make_user):
    from sqlmodel import Session
    from app.hub_models import PrintLog
    from conftest import test_engine

    admin = make_user("admin")
    plan = client.post("/api/hub/plan", headers=admin["h"], json={"title": "Chess Set"}).json()
    p = client.post("/api/hub/printers", headers=admin["h"], json={"name": "P2S", "connect_enabled": False}).json()

    with Session(test_engine) as s:
        s.add(PrintLog(
            title="knight.stl + rook.stl_B_A",
            printed_on="2026-12-17",
            printer_id=p["id"],
            outcome="success",
            duration_min=203,
            filament_g=35.9,
            source="bambu_cloud",
            external_job_id="cloud:555001",
            plan_item_id=plan["id"],
        ))
        s.add(PrintLog(
            title="knight.stl + rook.stl_B_A",
            printed_on="2026-12-17",
            printer_id=p["id"],
            outcome="success",
            duration_min=203,
            filament_g=35.9,
            source="bambu_cloud",
            external_job_id="cloud:555001",
        ))
        s.commit()

    logs = client.get("/api/hub/logs", headers=admin["h"]).json()
    assert len(logs) == 1
    assert logs[0]["plan_item_id"] == plan["id"]



