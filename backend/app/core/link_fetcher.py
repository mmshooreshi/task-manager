"""Multi-strategy web metadata & image extractor for 3D model URLs (MakerWorld, Printables, Thangs, Thingiverse, GitHub, etc.)."""
import gzip
import html
import ipaddress
import json
import re
import socket
import ssl
import urllib.error
import urllib.parse
import urllib.request
import zlib
from typing import Any, Dict, List, Optional

URL_RE = re.compile(r"https?://[^\s<>\"'\)\]]+", re.IGNORECASE)
META_RE = re.compile(r"<meta\s+([^>]+)>", re.IGNORECASE)
LINK_OEMBED_RE = re.compile(r"<link\s+([^>]+application/json\+oembed[^>]+)>", re.IGNORECASE)
ATTR_RE = re.compile(r'([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')')
TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
IMG_RE = re.compile(r"<img\s+[^>]*?(?:src|data-src)\s*=\s*[\"']([^\"']+)[\"']", re.IGNORECASE)
SRCSET_RE = re.compile(r"srcset\s*=\s*[\"']([^\"']+)[\"']", re.IGNORECASE)
JSONLD_RE = re.compile(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', re.IGNORECASE | re.DOTALL)
NEXTDATA_RE = re.compile(r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>', re.IGNORECASE | re.DOTALL)
CDN_IMG_RE = re.compile(
    r"https?://[^\s\"'<>\\]+?\.(?:jpg|jpeg|png|webp|avif)(?:\?[^\s\"'<>\\]*)?|https?://(?:storage\.googleapis\.com/thangs-[^\s\"'<>\\]+|makerworld\.bblmw\.com/[^\s\"'<>\\]+)",
    re.IGNORECASE,
)

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

SKIP_IMG_SUBSTR = (
    "favicon", "logo", "avatar", "icon-", "/icons/", "sprite",
    "badge", "placeholder", "1x1", "pixel", "blank.", "banner-ad",
)

CHALLENGE_TITLE_MARKERS = (
    "just a moment", "attention required", "cloudflare", "access denied",
    "verify you are human", "robot or human", "security check", "ddos-guard",
)

MATERIALS = ("PETG-CF", "PA-CF", "PLA-CF", "PLA+", "PETG", "PLA", "ASA", "ABS", "TPU", "PC", "PA")


def extract_urls_from_text(text: str, limit: int = 20) -> List[str]:
    seen = set()
    out: List[str] = []
    for m in URL_RE.finditer(text or ""):
        u = m.group(0).rstrip(".,;:")
        if u not in seen:
            seen.add(u)
            out.append(u)
            if len(out) >= limit:
                break
    return out


def _is_safe_public_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        return False
    try:
        infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
    except OSError:
        return False
    for info in infos:
        ip_str = info[4][0]
        try:
            ip = ipaddress.ip_address(ip_str)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return False
        except ValueError:
            return False
    return True


def _title_from_slug(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    parts = [p for p in parsed.path.split("/") if p]
    if not parts:
        return parsed.hostname or "3D Model"
    slug = urllib.parse.unquote(parts[-1])
    if slug.isdigit() and len(parts) >= 2:
        slug = urllib.parse.unquote(parts[-2])
    slug = re.sub(r"^\d+[-_]+", "", slug)
    slug = re.sub(r"[-_]+\d+$", "", slug)
    slug = re.sub(r"[-_]+", " ", slug).strip()
    return slug.title() if slug else (parsed.hostname or "3D Model")


def _clean_title(raw: str) -> str:
    t = html.unescape(raw or "").strip()
    t = re.sub(r"\s+", " ", t)
    if any(m in t.lower() for m in CHALLENGE_TITLE_MARKERS):
        return ""
    for sep in (
        " | MakerWorld", " - MakerWorld", " | Thangs", " - Thangs",
        " | Printables.com", " - Printables.com", " - Thingiverse", " by ", " - Free 3D Print Model",
    ):
        idx = t.find(sep)
        if idx > 4:
            t = t[:idx].strip()
    return t[:140]


def _good_image(url: str, base_url: str) -> Optional[str]:
    if not url:
        return None
    u = html.unescape(url.strip())
    if u.startswith("data:") or u.startswith("blob:"):
        return None
    u = urllib.parse.urljoin(base_url, u) if base_url else u
    low = u.lower()
    if not (low.startswith("http://") or low.startswith("https://")):
        return None
    if any(bad in low for bad in SKIP_IMG_SUBSTR):
        return None
    if low.endswith(".svg") or ".svg?" in low:
        return None
    return u


def _dedupe_images(candidates: List[str], base_url: str, limit: int = 16) -> List[str]:
    images: List[str] = []
    seen = set()
    for c in candidates:
        clean = _good_image(c, base_url)
        if clean and clean not in seen:
            seen.add(clean)
            images.append(clean)
            if len(images) >= limit:
                break
    return images


def _walk_json_for_hints(obj: Any, images: List[str], hints: Dict[str, Any], depth: int = 0) -> None:
    if depth > 8:
        return
    if isinstance(obj, dict):
        for k, v in obj.items():
            kl = str(k).lower()
            if isinstance(v, str):
                if any(w in kl for w in ("cover", "thumb", "image", "picture", "preview", "photo")):
                    if v.startswith("http"):
                        images.append(v)
                elif kl in ("title", "name", "designtitle") and not hints.get("title") and 3 <= len(v) <= 120:
                    hints["title"] = v
                elif kl in ("material", "filamenttype", "type") and not hints.get("material"):
                    vu = v.strip().upper()
                    if vu in MATERIALS:
                        hints["material"] = vu
            if isinstance(v, (int, float)) or (isinstance(v, str) and re.fullmatch(r"\d+(?:\.\d+)?", v.strip())):
                num = float(v)
                if num > 0:
                    if kl in ("costtime", "printtime", "estimatedprinttime", "prediction", "totalprediction", "printduration") and not hints.get("est_duration_min"):
                        hints["est_duration_min"] = max(1, round(num / 60)) if (kl in ("prediction", "costtime", "totalprediction", "printduration") or num > 180) else int(round(num))
                    elif kl in ("weight", "usedg", "usedgrams", "filamentweight", "totalweight", "weightgrams", "materialweight") and not hints.get("est_filament_g"):
                        if 0.5 <= num <= 10000:
                            hints["est_filament_g"] = round(num, 1)
            if isinstance(v, (dict, list)):
                _walk_json_for_hints(v, images, hints, depth + 1)
    elif isinstance(obj, list):
        for item in obj[:25]:
            _walk_json_for_hints(item, images, hints, depth + 1)


def _extract_duration_minutes(text: str) -> Optional[int]:
    # 1) "1d 4h 20m" / "2d 3h"
    m_d = re.search(
        r"\b(\d{1,2})\s*d(?:ays?)?\s*[, ]*\s*(\d{1,2})\s*h(?:ours?|rs?)?(?:\s*[, ]*\s*(\d{1,2})\s*m(?:ins?|inutes?)?)?\b",
        text,
        re.IGNORECASE,
    )
    if m_d:
        return int(m_d.group(1)) * 1440 + int(m_d.group(2)) * 60 + int(m_d.group(3) or 0)

    # 2) "3h 25m", "3 hrs, 25 mins", "2h05m", "1 hour 15 minutes"
    m_hm = re.search(
        r"\b(\d{1,3})\s*(?:hours?|hrs?|hr|h)\s*[,:]?\s*(?:and\s+)?(\d{1,2})\s*(?:minutes?|mins?|min|m)\b",
        text,
        re.IGNORECASE,
    )
    if m_hm:
        return int(m_hm.group(1)) * 60 + int(m_hm.group(2))

    # 3) Labeled HH:MM(:SS) e.g. "Print Time: 03:25" / "Est. Time 1:45:00"
    m_clk = re.search(
        r"(?:print\s*time|est(?:imated)?\s*(?:print\s*)?time|duration|time\s*to\s*print)\s*[:\-–]?\s*(\d{1,3}):(\d{2})(?::\d{2})?",
        text,
        re.IGNORECASE,
    )
    if m_clk:
        mins = int(m_clk.group(1)) * 60 + int(m_clk.group(2))
        if mins > 0:
            return mins

    # 4) Decimal or whole hours: "4.5 hrs", "3h", "2 hours"
    m_h = re.search(r"\b(\d{1,3}(?:\.\d+)?)\s*(?:hours?|hrs?|hr|h)\b", text, re.IGNORECASE)
    if m_h:
        mins = max(1, round(float(m_h.group(1)) * 60))
        if mins <= 20_000:
            return mins

    # 5) Minutes: "45 mins", "90m"
    m_m = re.search(r"\b(\d{1,4})\s*(?:minutes?|mins?|min)\b", text, re.IGNORECASE)
    if m_m:
        return max(1, int(m_m.group(1)))

    m_m_short = re.search(r"(?:time|duration|print|est\.?)[^.\n]{0,20}?\b(\d{1,3})\s*m\b", text, re.IGNORECASE)
    if m_m_short:
        return max(1, int(m_m_short.group(1)))
    return None


def _extract_weight_grams(text: str) -> Optional[float]:
    # 1) Prioritize numbers immediately near filament / weight labels
    labeled = re.search(
        r"(?:filament(?:\s*(?:weight|used|usage|amount))?|material\s*weight|total\s*weight|weight|mass)\s*[:\-–~]?\s*(\d{1,4}(?:\.\d{1,2})?)\s*(kg|g|grams?)\b",
        text,
        re.IGNORECASE,
    )
    if labeled:
        val = float(labeled.group(1))
        if labeled.group(2).lower() == "kg":
            val *= 1000.0
        if 0.5 <= val <= 10000.0:
            return round(val, 1)

    # 2) Kilograms fallback ("1.25 kg")
    m_kg = re.search(r"\b(\d{1,2}(?:\.\d{1,2})?)\s*kg\b", text, re.IGNORECASE)
    if m_kg:
        val = float(m_kg.group(1)) * 1000.0
        if 50.0 <= val <= 10000.0:
            return round(val, 1)

    # 3) Explicit "58.2 g", "125g", "240 grams"
    for m_g in re.finditer(r"~?\b(\d{1,4}(?:\.\d{1,2})?)\s*(?:grams?|g)\b", text, re.IGNORECASE):
        # Skip noise like "5G" (uppercase standalone cellular) if integer 4/5 followed by uppercase G with no space
        full = m_g.group(0)
        if full.endswith("G") and not re.search(r"\sG$", full) and float(m_g.group(1)) in (3, 4, 5):
            continue
        w = float(m_g.group(1))
        if 1.0 <= w <= 5000.0:
            return round(w, 1)
    return None


def _guess_metrics_from_text(text: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    # Collapse excess newlines/spaces cleanly while preserving line context
    norm = re.sub(r"[ \t]+", " ", text or "")
    norm = re.sub(r"\n{2,}", "\n", norm)

    dur = _extract_duration_minutes(norm)
    if dur is not None:
        out["est_duration_min"] = dur

    wt = _extract_weight_grams(norm)
    if wt is not None:
        out["est_filament_g"] = wt

    upper = norm.upper()
    for mat in MATERIALS:
        if re.search(rf"(?<![A-Z0-9]){re.escape(mat)}(?![A-Z0-9+_-])", upper):
            out["material"] = mat
            break
    return out


def _read_decoded_body(resp: Any, max_bytes: int = 1_500_000) -> bytes:
    raw = resp.read(max_bytes)
    enc = (resp.headers.get("Content-Encoding") or "").lower()
    if "gzip" in enc:
        try:
            return gzip.decompress(raw)
        except Exception:
            return raw
    if "deflate" in enc:
        try:
            return zlib.decompress(raw)
        except Exception:
            return raw
    return raw


def _http_request(
    url: str,
    *,
    method: str = "GET",
    data: Optional[bytes] = None,
    headers: Optional[Dict[str, str]] = None,
    timeout: int = 10,
) -> Dict[str, Any]:
    hdrs = {
        "User-Agent": USER_AGENT,
        "Accept-Encoding": "gzip, deflate",
        "Accept-Language": "en-US,en;q=0.9",
    }
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    ctx = ssl.create_default_context()
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        body = _read_decoded_body(resp)
        return {"status": resp.status, "ctype": ctype, "body": body, "final_url": resp.geturl()}


def parse_content_metadata(url: str, content: str) -> Dict[str, Any]:
    """Parse either HTML markup or plain copied page text (Cmd+A / Cmd+C) into rich metadata."""
    url = (url or "").strip()
    raw = (content or "").strip()
    fallback_title = _title_from_slug(url) if url else "Untitled print"
    plain_part = ""
    text = raw
    if "\n<!--WANDOS_HTML-->\n" in raw:
        plain_part, text = raw.split("\n<!--WANDOS_HTML-->\n", 1)
        plain_part = plain_part.strip()
        text = text.strip()

    looks_like_html = bool(
        re.search(r"<\s*(?:!doctype|html|head|meta|title|body|img|div|script)\b", text, re.IGNORECASE)
    )

    if looks_like_html:
        meta: Dict[str, str] = {}
        raw_images: List[str] = []
        for m in META_RE.finditer(text):
            attrs = {k.lower(): (v1 or v2) for k, v1, v2 in ATTR_RE.findall(m.group(1))}
            key = (attrs.get("property") or attrs.get("name") or "").lower()
            val = attrs.get("content") or ""
            if key and val:
                if key in ("og:image", "og:image:secure_url", "twitter:image", "twitter:image:src"):
                    raw_images.append(val)
                elif key not in meta:
                    meta[key] = val

        hints: Dict[str, Any] = {}
        for jm in JSONLD_RE.finditer(text):
            try:
                _walk_json_for_hints(json.loads(jm.group(1)), raw_images, hints)
            except ValueError:
                pass
        nm = NEXTDATA_RE.search(text)
        if nm:
            try:
                _walk_json_for_hints(json.loads(nm.group(1)), raw_images, hints)
            except ValueError:
                pass

        for im in IMG_RE.finditer(text):
            raw_images.append(im.group(1))
        for sm in SRCSET_RE.finditer(text):
            first_src = sm.group(1).split(",")[0].strip().split()[0] if sm.group(1) else ""
            if first_src:
                raw_images.append(first_src)
        if len(raw_images) < 8:
            for cm in CDN_IMG_RE.finditer(text):
                raw_images.append(cm.group(0))
                if len(raw_images) >= 30:
                    break

        images = _dedupe_images(raw_images, url)
        title_raw = meta.get("og:title") or meta.get("twitter:title") or hints.get("title") or ""
        if not title_raw:
            tm = TITLE_RE.search(text)
            if tm:
                title_raw = tm.group(1)
        if not title_raw and plain_part:
            plain_lines = [
                re.sub(r"\s+", " ", ln).strip()
                for ln in plain_part.splitlines()
                if 4 <= len(ln.strip()) <= 130 and not ln.strip().startswith("http")
            ]
            if plain_lines:
                title_raw = plain_lines[0]

        cleaned_title = _clean_title(title_raw)
        if not cleaned_title and any(m in text[:2500].lower() for m in CHALLENGE_TITLE_MARKERS):
            return {
                "source_url": url,
                "title": fallback_title,
                "description": "",
                "image_url": None,
                "images": [],
                "est_duration_min": None,
                "est_filament_g": None,
                "material": None,
                "blocked": True,
                "strategy": "challenge_page",
                "warning": "Site showed a verification page — open in popup or paste details manually.",
            }

        title = cleaned_title or fallback_title
        desc = html.unescape(meta.get("og:description") or meta.get("description") or "").strip()[:400]
        # Strip scripts/styles/SVGs BEFORE slicing so sidebar print time & grams aren't lost after 30k raw HTML bytes
        stripped_html = re.sub(r"<(script|style|svg|noscript)\b[^>]*>.*?</\1>", " ", text[:300_000], flags=re.IGNORECASE | re.DOTALL)
        visible_text = re.sub(r"<[^>]+>", " ", stripped_html)
        metrics = _guess_metrics_from_text(f"{plain_part}\n{title} {desc} {visible_text}")
        est_dur = hints.get("est_duration_min") or metrics.get("est_duration_min")
        est_g = hints.get("est_filament_g") or metrics.get("est_filament_g")
        return {
            "source_url": url,
            "title": title,
            "description": desc,
            "image_url": images[0] if images else None,
            "images": images,
            "est_duration_min": est_dur,
            "est_filament_g": est_g,
            "material": hints.get("material") or metrics.get("material"),
            "blocked": False,
            "strategy": "html",
            "warning": None if images else "No preview image detected automatically — drag a photo or paste an image URL.",
        }

    # Plain copied page text / markdown / URL paste
    raw_images = [cm.group(0) for cm in CDN_IMG_RE.finditer(text)]
    images = _dedupe_images(raw_images, url)
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines()]
    noise = {"sign in", "log in", "login", "register", "explore", "home", "models", "contests", "follow", "download"}
    meaningful = [
        ln for ln in lines
        if 4 <= len(ln) <= 130 and not ln.startswith("http") and ln.lower() not in noise
    ]
    title = _clean_title(meaningful[0]) if meaningful else ""
    if not title:
        title = fallback_title
    metrics = _guess_metrics_from_text(text)
    desc_lines = [ln for ln in meaningful[1:5] if len(ln) > 12]
    desc = " · ".join(desc_lines)[:350]
    return {
        "source_url": url,
        "title": title,
        "description": desc,
        "image_url": images[0] if images else None,
        "images": images,
        "est_duration_min": metrics.get("est_duration_min"),
        "est_filament_g": metrics.get("est_filament_g"),
        "material": metrics.get("material"),
        "blocked": False,
        "strategy": "user_paste",
        "warning": None,
    }


def _try_printables_api(url: str, timeout: int) -> Optional[Dict[str, Any]]:
    m = re.search(r"printables\.com/(?:[a-z-]+/)?model/(\d+)", url, re.IGNORECASE)
    if not m:
        return None
    model_id = m.group(1)
    query = """
    query PrintMeta($id: ID!) {
      print(id: $id) {
        id
        name
        summary
        images { filePath }
        gcodes { printDuration weight material { name } }
      }
    }
    """
    payload = json.dumps({"query": query, "variables": {"id": model_id}}).encode("utf-8")
    res = _http_request(
        "https://api.printables.com/graphql/",
        method="POST",
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        timeout=timeout,
    )
    data = json.loads(res["body"].decode("utf-8", errors="replace"))
    pr = ((data or {}).get("data") or {}).get("print")
    if not pr:
        return None
    imgs = _dedupe_images(
        [f"https://media.printables.com/{img['filePath']}" for img in (pr.get("images") or []) if img.get("filePath")],
        url,
    )
    gcodes = pr.get("gcodes") or []
    dur_s = next((g.get("printDuration") for g in gcodes if g.get("printDuration")), None)
    weight_g = next((g.get("weight") for g in gcodes if g.get("weight")), None)
    mat_name = next(((g.get("material") or {}).get("name") for g in gcodes if (g.get("material") or {}).get("name")), None)
    summary = html.unescape(pr.get("summary") or "").strip()[:400]
    metrics = _guess_metrics_from_text(f"{pr.get('name', '')} {summary} {mat_name or ''}")
    return {
        "source_url": url,
        "title": _clean_title(pr.get("name") or "") or _title_from_slug(url),
        "description": summary,
        "image_url": imgs[0] if imgs else None,
        "images": imgs,
        "est_duration_min": max(1, round(dur_s / 60)) if dur_s else metrics.get("est_duration_min"),
        "est_filament_g": round(float(weight_g), 1) if weight_g else metrics.get("est_filament_g"),
        "material": metrics.get("material") or mat_name,
        "blocked": False,
        "strategy": "printables_api",
        "warning": None if imgs else "No preview image detected — paste one manually.",
    }


def _try_makerworld_api(url: str, timeout: int) -> Optional[Dict[str, Any]]:
    m = re.search(r"makerworld\.com/(?:[a-z-]+/)?models/(\d+)", url, re.IGNORECASE)
    if not m:
        return None
    design_id = m.group(1)
    api_url = f"https://makerworld.com/api/v1/design-service/design/{design_id}"
    res = _http_request(
        api_url,
        headers={
            "Accept": "application/json, text/plain, */*",
            "Referer": url,
            "Origin": "https://makerworld.com",
        },
        timeout=timeout,
    )
    data = json.loads(res["body"].decode("utf-8", errors="replace"))
    if not isinstance(data, dict) or not (data.get("title") or data.get("coverUrl")):
        return None
    raw_imgs: List[str] = []
    if data.get("coverUrl"):
        raw_imgs.append(data["coverUrl"])
    ext = data.get("designExtension") or {}
    for pic in ext.get("design_pictures") or []:
        if isinstance(pic, dict) and pic.get("url"):
            raw_imgs.append(pic["url"])
    hints: Dict[str, Any] = {}
    _walk_json_for_hints(data.get("instances") or [], raw_imgs, hints)
    imgs = _dedupe_images(raw_imgs, url)
    desc = html.unescape(re.sub(r"<[^>]+>", " ", data.get("summary") or "")).strip()[:400]
    metrics = _guess_metrics_from_text(f"{data.get('title', '')} {desc}")
    return {
        "source_url": url,
        "title": _clean_title(data.get("title") or "") or _title_from_slug(url),
        "description": desc,
        "image_url": imgs[0] if imgs else None,
        "images": imgs,
        "est_duration_min": hints.get("est_duration_min") or metrics.get("est_duration_min"),
        "est_filament_g": hints.get("est_filament_g") or metrics.get("est_filament_g"),
        "material": hints.get("material") or metrics.get("material"),
        "blocked": False,
        "strategy": "makerworld_api",
        "warning": None if imgs else "No preview image detected — paste one manually.",
    }


def _try_thangs_api(url: str, timeout: int) -> Optional[Dict[str, Any]]:
    m = re.search(r"thangs\.com/(?:[^/]+/)?(?:m|3d-model)/[^/]*?(\d+)|thangs\.com/designer/[^/]+/3d-model/.*-(\d+)", url, re.IGNORECASE)
    model_id = (m.group(1) or m.group(2)) if m else None
    if not model_id:
        return None
    res = _http_request(
        f"https://thangs.com/api/models/{model_id}",
        headers={"Accept": "application/json", "Referer": url},
        timeout=timeout,
    )
    data = json.loads(res["body"].decode("utf-8", errors="replace"))
    if not isinstance(data, dict) or not data.get("name"):
        return None
    raw_imgs: List[str] = []
    _walk_json_for_hints(data, raw_imgs, {})
    imgs = _dedupe_images(raw_imgs, url)
    desc = html.unescape(data.get("description") or "").strip()[:400]
    metrics = _guess_metrics_from_text(f"{data.get('name', '')} {desc}")
    return {
        "source_url": url,
        "title": _clean_title(data.get("name") or "") or _title_from_slug(url),
        "description": desc,
        "image_url": imgs[0] if imgs else None,
        "images": imgs,
        "est_duration_min": metrics.get("est_duration_min"),
        "est_filament_g": metrics.get("est_filament_g"),
        "material": metrics.get("material"),
        "blocked": False,
        "strategy": "thangs_api",
        "warning": None if imgs else "No preview image detected — paste one manually.",
    }


def _try_github_api(url: str, timeout: int) -> Optional[Dict[str, Any]]:
    m = re.match(r"https?://github\.com/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)", url, re.IGNORECASE)
    if not m:
        return None
    owner, repo = m.group(1), m.group(2).removesuffix(".git")
    res = _http_request(
        f"https://api.github.com/repos/{owner}/{repo}",
        headers={"Accept": "application/vnd.github+json"},
        timeout=timeout,
    )
    data = json.loads(res["body"].decode("utf-8", errors="replace"))
    og_img = f"https://opengraph.githubassets.com/1/{owner}/{repo}"
    imgs = _dedupe_images([og_img, (data.get("owner") or {}).get("avatar_url", "")], url)
    return {
        "source_url": url,
        "title": data.get("name") or repo,
        "description": (data.get("description") or "")[:400],
        "image_url": imgs[0] if imgs else None,
        "images": imgs,
        "est_duration_min": None,
        "est_filament_g": None,
        "material": None,
        "blocked": False,
        "strategy": "github_api",
        "warning": None,
    }


def _try_oembed(url: str, timeout: int) -> Optional[Dict[str, Any]]:
    host = (urllib.parse.urlparse(url).hostname or "").lower()
    endpoint: Optional[str] = None
    q_url = urllib.parse.quote(url, safe="")
    if "youtube.com" in host or "youtu.be" in host:
        endpoint = f"https://www.youtube.com/oembed?url={q_url}&format=json"
    elif "sketchfab.com" in host:
        endpoint = f"https://sketchfab.com/oembed?url={q_url}"
    elif "thingiverse.com" in host:
        endpoint = f"https://www.thingiverse.com/oembed?url={q_url}&format=json"
    elif "vimeo.com" in host:
        endpoint = f"https://vimeo.com/api/oembed.json?url={q_url}"
    if not endpoint:
        return None
    res = _http_request(endpoint, headers={"Accept": "application/json"}, timeout=timeout)
    data = json.loads(res["body"].decode("utf-8", errors="replace"))
    thumb = data.get("thumbnail_url")
    imgs = _dedupe_images([thumb] if thumb else [], url)
    title = _clean_title(data.get("title") or "") or _title_from_slug(url)
    return {
        "source_url": url,
        "title": title,
        "description": (data.get("author_name") and f"By {data['author_name']}") or "",
        "image_url": imgs[0] if imgs else None,
        "images": imgs,
        "est_duration_min": None,
        "est_filament_g": None,
        "material": None,
        "blocked": False,
        "strategy": "oembed",
        "warning": None if imgs else "No preview image detected — paste one manually.",
    }


def fetch_model_metadata(url: str, timeout: int = 12) -> Dict[str, Any]:
    """Multi-strategy public metadata extractor (structured APIs -> oEmbed -> HTML) with graceful editable fallback."""
    url = (url or "").strip()
    fallback_title = _title_from_slug(url)
    base_result: Dict[str, Any] = {
        "source_url": url,
        "title": fallback_title,
        "description": "",
        "image_url": None,
        "images": [],
        "est_duration_min": None,
        "est_filament_g": None,
        "material": None,
        "blocked": False,
        "strategy": "url_slug",
        "warning": None,
    }

    if not _is_safe_public_url(url):
        base_result["warning"] = "Invalid or non-public URL — edit fields manually."
        return base_result

    last_http_code: Optional[int] = None

    # Strategy 1: Public platform APIs / GraphQL / oEmbed
    for strat in (_try_printables_api, _try_makerworld_api, _try_thangs_api, _try_github_api, _try_oembed):
        try:
            res = strat(url, timeout)
            if res:
                return res
        except urllib.error.HTTPError as e:
            last_http_code = e.code
        except Exception:
            pass

    # Strategy 2: Direct HTML / Image fetch with gzip/deflate decoding
    try:
        res = _http_request(
            url,
            headers={
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/*;q=0.8,*/*;q=0.7",
                "Sec-Fetch-Dest": "document",
                "Sec-Fetch-Mode": "navigate",
                "Sec-Fetch-Site": "none",
                "Upgrade-Insecure-Requests": "1",
            },
            timeout=timeout,
        )
        if "image/" in res["ctype"]:
            return {
                **base_result,
                "image_url": url,
                "images": [url],
                "strategy": "direct_image",
            }
        parsed = parse_content_metadata(url, res["body"].decode("utf-8", errors="replace"))
        parsed["strategy"] = parsed.get("strategy") or "direct_html"
        return parsed
    except urllib.error.HTTPError as e:
        code = e.code
        is_block = code in (401, 403, 429, 503)
        base_result["blocked"] = is_block
        base_result["strategy"] = f"http_{code}"
        base_result["warning"] = (
            f"Site returned HTTP {code} (bot protection) — open in popup, paste page text/image, or edit inline below."
            if is_block
            else f"Site returned HTTP {code} — edit fields manually below."
        )
        return base_result
    except Exception as e:
        if last_http_code in (401, 403, 429):
            base_result["blocked"] = True
            base_result["strategy"] = f"http_{last_http_code}"
            base_result["warning"] = (
                f"Site returned HTTP {last_http_code} (bot protection) — open in popup, paste page text/image, or edit inline below."
            )
            return base_result
        base_result["warning"] = f"Could not fetch page ({e}) — open in popup or edit details inline."
        return base_result
