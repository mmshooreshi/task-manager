"""Tests for Filament Inventory, Print Planner, and URL metadata extraction."""
from app.core.link_fetcher import (
    _guess_metrics_from_text,
    _title_from_slug,
    extract_urls_from_text,
    parse_content_metadata,
)


def test_filament_and_plan_lifecycle(client, make_user):
    admin = make_user("admin")
    h = admin["h"]

    # Create a filament spool
    r = client.post(
        "/api/hub/filaments",
        json={
            "name": "Bambu PLA Matte Charcoal",
            "brand": "Bambu Lab",
            "material": "PLA",
            "color_hex": "#1e293b",
            "initial_g": 1000,
            "remaining_g": 800,
            "price": 24.99,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    spool = r.json()
    assert spool["remaining_g"] == 800

    # Create a planned print linked to that spool
    r = client.post(
        "/api/hub/plan",
        json={
            "title": "Gridfinity Bin 2x3",
            "group_name": "Office",
            "scheduled_date": "2026-12-14",
            "est_duration_min": 140,
            "est_filament_g": 75.5,
            "spool_id": spool["id"],
            "image_candidates": ["https://example.com/a.jpg", "https://example.com/b.jpg"],
            "image_url": "https://example.com/a.jpg",
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    plan = r.json()
    assert plan["group_name"] == "Office"
    assert len(plan["image_candidates"]) == 2

    # Postpone updates scheduled_date automatically
    r = client.put(
        f"/api/hub/plan/{plan['id']}",
        json={"status": "postponed", "postponed_to": "2026-12-16"},
        headers=h,
    )
    assert r.status_code == 200
    assert r.json()["scheduled_date"] == "2026-12-16"

    # Marking as printed deducts est_filament_g from linked spool
    r = client.put(f"/api/hub/plan/{plan['id']}", json={"status": "printed"}, headers=h)
    assert r.status_code == 200
    assert r.json()["status"] == "printed"

    spools = client.get("/api/hub/filaments", headers=h).json()
    assert spools[0]["remaining_g"] == 724.5

    # Reorder & batch create
    r = client.post(
        "/api/hub/plan/batch-create",
        json=[
            {"title": "Batch A", "group_name": "Orders", "scheduled_date": "2026-12-17"},
            {"title": "Batch B", "group_name": "Orders"},
        ],
        headers=h,
    )
    assert r.status_code == 201
    created = r.json()
    assert len(created) == 2

    r = client.post(
        "/api/hub/plan/reorder",
        json=[{"id": created[1]["id"], "scheduled_date": "2026-12-18", "order_index": 0}],
        headers=h,
    )
    assert r.status_code == 200
    items = client.get("/api/hub/plan", headers=h).json()
    moved = next(x for x in items if x["id"] == created[1]["id"])
    assert moved["scheduled_date"] == "2026-12-18"


def test_link_fetcher_helpers():
    urls = extract_urls_from_text(
        "Check https://makerworld.com/en/models/1070011-kinetic-planter, and https://thangs.com/m/99999!"
    )
    assert len(urls) == 2
    assert _title_from_slug("https://makerworld.com/en/models/1070011-kinetic-planter") == "Kinetic Planter"
    metrics = _guess_metrics_from_text("Print time 3h 25m, uses 84.5 g of PETG-CF")
    assert metrics["est_duration_min"] == 205
    assert metrics["est_filament_g"] == 84.5
    assert metrics["material"] == "PETG-CF"


def test_parse_content_metadata_and_endpoint(client, make_user):
    admin = make_user("admin")
    h = admin["h"]

    # 1. Challenge HTML page should be flagged blocked=True and fall back cleanly to slug title
    ch = parse_content_metadata(
        "https://makerworld.com/en/models/1070011-kinetic-planter",
        "<html><head><title>Just a moment...</title></head><body>Verify you are human</body></html>",
    )
    assert ch["blocked"] is True
    assert ch["title"] == "Kinetic Planter"

    # 2. Copied plain text (Cmd+A Cmd+C from popup) via /api/hub/plan/parse-content
    sample_text = (
        "Sign in\n"
        "Geometric Desk Organizer V2\n"
        "Estimated Print Time: 2h 45m · Filament: 92.5 g PLA+\n"
        "Fits Bambu P1S/P2S plates with zero supports.\n"
        "https://cdn.example.com/organizer-cover.webp\n"
    )
    r = client.post(
        "/api/hub/plan/parse-content",
        json={"url": "https://makerworld.com/en/models/1234-organizer", "content": sample_text},
        headers=h,
    )
    assert r.status_code == 200, r.text
    meta = r.json()
    assert meta["title"] == "Geometric Desk Organizer V2"
    assert meta["est_duration_min"] == 165
    assert meta["est_filament_g"] == 92.5
    assert meta["material"] == "PLA+"
    assert meta["image_url"] == "https://cdn.example.com/organizer-cover.webp"
    assert meta["strategy"] == "user_paste"

    # 3. proxy-image blocks private/localhost URLs safely (SSRF guard)
    r_ssrf = client.get("/api/hub/plan/proxy-image", params={"url": "http://127.0.0.1/secret.png"}, headers=h)
    assert r_ssrf.status_code == 400


def test_filament_vendor_fields_and_batch_purchase(client, make_user):
    admin = make_user("admin")
    h = admin["h"]

    r = client.post(
        "/api/hub/filaments/batch",
        json={
            "spool": {
                "brand": "eSUN",
                "material": "PETG",
                "color_name": "Black",
                "color_hex": "#1e293b",
                "initial_g": 1000,
                "remaining_g": 1000,
                "price": 950000,
                "currency": "IRT",
                "purchased_on": "2026-12-14",
                "vendor_name": "Tehran 3D Filament",
                "vendor_phone": "021-88990011",
                "vendor_url": "https://tehran3d.example/petg",
            },
            "quantity": 3,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    rows = r.json()
    assert len(rows) == 3
    assert rows[0]["name"].startswith("eSUN PETG Black")
    assert rows[0]["vendor_name"] == "Tehran 3D Filament"
    assert rows[0]["vendor_phone"] == "021-88990011"
    assert rows[0]["vendor_url"] == "https://tehran3d.example/petg"
    assert rows[0]["currency"] == "IRT"

