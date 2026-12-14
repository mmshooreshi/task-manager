from app.core.link_fetcher import parse_content_metadata


def test_smart_paste_thangs_combined_plain_and_html():
    url = "https://thangs.com/designer/NaturalVectors/3d-model/Planter%20Pot%20Ramen%20with%20Straight%20Base-1088867"
    plain = """
Planter Pot Ramen with Straight Base
NaturalVectors
Estimated Print Time: 4h 35m
Filament Weight: 148.5 g
Material: PLA+
"""
    html = (
        '<div style="color:black">' + ("x" * 35000) + "</div>"
        '<img src="https://storage.googleapis.com/thangs-thumbnails/models/abc123" />'
    )
    combined = f"{plain.strip()}\n<!--WANDOS_HTML-->\n{html}"
    meta = parse_content_metadata(url, combined)
    assert meta["title"] == "Planter Pot Ramen with Straight Base"
    assert meta["est_duration_min"] == 275
    assert meta["est_filament_g"] == 148.5
    assert meta["material"] == "PLA+"
    assert meta["image_url"] == "https://storage.googleapis.com/thangs-thumbnails/models/abc123"


def test_smart_paste_kg_days_and_hhmm():
    meta = parse_content_metadata(
        "https://thangs.com/designer/x/3d-model/Big-Print-999",
        "Big Print\nPrint Time: 03:20\nFilament: 1.15 kg\nPETG",
    )
    assert meta["est_duration_min"] == 200
    assert meta["est_filament_g"] == 1150.0
    assert meta["material"] == "PETG"


def test_makerworld_next_data_prediction_under_180_and_used_g():
    html = (
        '<script id="__NEXT_DATA__" type="application/json">'
        '{"props":{"pageProps":{"design":{"title":"Tiny Clip","instances":[{"prediction":"150","filaments":[{"type":"PETG","usedG":34.6}]}]}}}}'
        '</script>'
    )
    meta = parse_content_metadata("https://makerworld.com/en/models/12345", html)
    assert meta["est_duration_min"] == 2
    assert meta["est_filament_g"] == 34.6
    assert meta["material"] == "PETG"
