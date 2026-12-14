import json
from sqlmodel import Session

from app.core import bambu_cloud, log_media
from app.hub_models import Printer, PrintLog
from conftest import test_engine

TINY_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 16
TINY_JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 16


def test_expired_bambu_s3_photo_refreshes_and_caches(client, make_user, monkeypatch):
    admin = make_user("admin")
    tok = client.get("/api/library/media-token", headers=admin["h"]).json()["token"]

    log_media._printer_tasks_cache.clear()
    log_media._neg_cache.clear()

    with Session(test_engine) as s:
        p = Printer(
            name="P2S Lab",
            model="P2S",
            connection_mode="cloud",
            serial="01P00A0001",
            cloud_region="global",
            cloud_token="jwt-token-xyz",
        )
        s.add(p)
        s.commit()
        s.refresh(p)

        lg = PrintLog(
            title="Planter Pot 014",
            printer_id=p.id,
            outcome="success",
            source="bambu_cloud",
            external_job_id="cloud:998877",
            cover_url="https://or-cloud-device-prod.s3.amazonaws.com/expired-cover.png?X-Amz-Signature=old",
            raw_cloud_json=json.dumps(
                {
                    "cloud_task": {
                        "id": 998877,
                        "cover": "https://or-cloud-device-prod.s3.amazonaws.com/expired-cover.png?X-Amz-Signature=old",
                        "snapShot": "https://or-cloud-device-prod.s3.amazonaws.com/expired-snap.jpg?X-Amz-Signature=old",
                    }
                }
            ),
        )
        s.add(lg)
        s.commit()
        s.refresh(lg)
        log_id = lg.id

    log_media.delete_log_cached_photos(log_id)

    # First URL returns None (simulating S3 403 AccessDenied XML error); fresh URLs succeed
    def fake_download(url: str, timeout: int = 10):
        if "X-Amz-Signature=old" in url:
            return None
        if "fresh-snap" in url:
            return TINY_JPG
        if "fresh-cover" in url:
            return TINY_PNG
        return None

    cloud_calls = 0

    def fake_fetch_tasks(token: str, region: str = "global", device_id=None, limit: int = 50, offset: int = 0):
        nonlocal cloud_calls
        cloud_calls += 1
        return [
            {
                "id": 998877,
                "cover": "https://or-cloud-device-prod.s3.amazonaws.com/fresh-cover.png?X-Amz-Signature=new",
                "snapShot": "https://or-cloud-device-prod.s3.amazonaws.com/fresh-snap.jpg?X-Amz-Signature=new",
            }
        ]

    monkeypatch.setattr(log_media, "_download_image", fake_download)
    monkeypatch.setattr(bambu_cloud, "fetch_tasks", fake_fetch_tasks)

    # Requesting expired snapshot automatically refreshes from Bambu Cloud & returns JPEG
    r_snap = client.get(f"/api/hub/logs/{log_id}/photo/snapshot?token={tok}")
    assert r_snap.status_code == 200
    assert r_snap.headers["content-type"] == "image/jpeg"
    assert r_snap.content == TINY_JPG
    assert cloud_calls == 1

    # Sibling cover was warmed at the same time -> zero extra cloud calls
    r_cov = client.get(f"/api/hub/logs/{log_id}/photo/cover?token={tok}")
    assert r_cov.status_code == 200
    assert r_cov.headers["content-type"] == "image/png"
    assert r_cov.content == TINY_PNG
    assert cloud_calls == 1

    # Even if download helper disappears completely, disk cache serves subsequent hits
    monkeypatch.setattr(log_media, "_download_image", lambda url, timeout=10: None)
    r_snap2 = client.get(f"/api/hub/logs/{log_id}/photo/snapshot?token={tok}")
    assert r_snap2.status_code == 200 and r_snap2.content == TINY_JPG

    # Deleting the print log cleans up local cached photos
    assert client.delete(f"/api/hub/logs/{log_id}", headers=admin["h"]).status_code == 204
    assert log_media.read_cached_photo(log_id, "snapshot") is None
    assert log_media.read_cached_photo(log_id, "cover") is None


def test_detect_image_mime_rejects_s3_xml_error():
    xml_error = b'<?xml version="1.0" encoding="UTF-8"?><Error><Code>AccessDenied</Code></Error>'
    assert log_media.detect_image_mime(xml_error) is None
    assert log_media.detect_image_mime(TINY_JPG) == "image/jpeg"
    assert log_media.detect_image_mime(TINY_PNG) == "image/png"
