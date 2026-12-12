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
