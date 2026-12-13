"""Safe web metadata & image extractor for 3D model URLs (MakerWorld, Thangs, Printables, etc.)."""
import html
import ipaddress
import json
import re
import socket
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

URL_RE = re.compile(r"https?://[^\s<>\"'\)\]]+", re.IGNORECASE)
META_RE = re.compile(r"<meta\s+([^>]+)>", re.IGNORECASE)
ATTR_RE = re.compile(r'([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')')
TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.IGNORECASE | re.DOTALL)
IMG_RE = re.compile(r"<img\s+[^>]*?src\s*=\s*[\"']([^\"']+)[\"']", re.IGNORECASE)
JSONLD_RE = re.compile(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', re.IGNORECASE | re.DOTALL)
NEXTDATA_RE = re.compile(r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>', re.IGNORECASE | re.DOTALL)
CDN_IMG_RE = re.compile(
    r"https?://[^\s\"'<>\\]+?\.(?:jpg|jpeg|png|webp)(?:\?[^\s\"'<>\\]*)?",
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
    # Strip trailing numeric IDs like "1070011-kinetic-planter" or "model-12345"
    slug = re.sub(r"^\d+[-_]+", "", slug)
    slug = re.sub(r"[-_]+\d+$", "", slug)
    slug = re.sub(r"[-_]+", " ", slug).strip()
    return slug.title() if slug else (parsed.hostname or "3D Model")


def _clean_title(raw: str) -> str:
    t = html.unescape(raw or "").strip()
    t = re.sub(r"\s+", " ", t)
    for sep in (" | MakerWorld", " - MakerWorld", " | Thangs", " - Thangs", " | Printables.com", " by ", " - Free 3D Print Model"):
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
    u = urllib.parse.urljoin(base_url, u)
    low = u.lower()
    if any(bad in low for bad in SKIP_IMG_SUBSTR):
        return None
    if low.endswith(".svg") or ".svg?" in low:
        return None
    return u


def _walk_json_for_hints(obj: Any, images: List[str], hints: Dict[str, Any], depth: int = 0) -> None:
    if depth > 7:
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
            elif isinstance(v, (int, float)) and v > 0:
                if kl in ("costtime", "printtime", "estimatedprinttime", "prediction") and not hints.get("est_duration_min"):
                    # Bambu / Printables store seconds (> 180)
                    hints["est_duration_min"] = max(1, round(v / 60)) if v > 180 else int(round(v))
                elif kl in ("weight", "filamentweight", "totalweight") and not hints.get("est_filament_g"):
                    if 0.5 <= float(v) <= 10000:
                        hints["est_filament_g"] = round(float(v), 1)
            else:
                _walk_json_for_hints(v, images, hints, depth + 1)
    elif isinstance(obj, list):
        for item in obj[:25]:
            _walk_json_for_hints(item, images, hints, depth + 1)


def _guess_metrics_from_text(text: str) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    # Duration patterns: "3h 25m", "11 h 15 min", "4.5h", "2.3 hrs"
    m_hm = re.search(r"\b(\d{1,3})\s*h(?:ours?|rs?)?\s*(\d{1,2})\s*m(?:in)?\b", text, re.IGNORECASE)
    if m_hm:
        out["est_duration_min"] = int(m_hm.group(1)) * 60 + int(m_hm.group(2))
    else:
        m_h = re.search(r"\b(\d{1,2}(?:\.\d+)?)\s*(?:hours?|hrs?)\b", text, re.IGNORECASE)
        if m_h:
            out["est_duration_min"] = max(1, round(float(m_h.group(1)) * 60))

    # Weight patterns: "58.2 g", "125g", "240 grams"
    m_g = re.search(r"\b(\d{1,4}(?:\.\d{1,2})?)\s*(?:g|grams?)\b", text, re.IGNORECASE)
    if m_g:
        w = float(m_g.group(1))
        if 1.0 <= w <= 5000.0:
            out["est_filament_g"] = round(w, 1)

    upper = text.upper()
    for mat in MATERIALS:
        if re.search(rf"\b{re.escape(mat)}\b", upper):
            out["material"] = mat
            break
    return out


def fetch_model_metadata(url: str, timeout: int = 12) -> Dict[str, Any]:
    """Fetch title, candidate image URLs, description, and best-effort print estimates from a URL."""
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
        "warning": None,
    }

    if not _is_safe_public_url(url):
        base_result["warning"] = "Invalid or non-public URL — fill details manually."
        return base_result

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            ctype = (resp.headers.get("Content-Type") or "").lower()
            raw_bytes = resp.read(1_500_000)  # cap at 1.5 MB
            if "image/" in ctype:
                base_result["image_url"] = url
                base_result["images"] = [url]
                return base_result
            body = raw_bytes.decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        base_result["warning"] = f"Site returned HTTP {e.code} (likely bot protection) — title guessed from URL; you can paste an image URL or edit manually."
        return base_result
    except Exception as e:
        base_result["warning"] = f"Could not fetch page ({e}) — fill details manually."
        return base_result

    meta: Dict[str, str] = {}
    raw_images: List[str] = []
    for m in META_RE.finditer(body):
        attrs = {k.lower(): (v1 or v2) for k, v1, v2 in ATTR_RE.findall(m.group(1))}
        key = (attrs.get("property") or attrs.get("name") or "").lower()
        val = attrs.get("content") or ""
        if key and val:
            if key in ("og:image", "og:image:secure_url", "twitter:image", "twitter:image:src"):
                raw_images.append(val)
            elif key not in meta:
                meta[key] = val

    hints: Dict[str, Any] = {}
    # Parse JSON-LD
    for jm in JSONLD_RE.finditer(body):
        try:
            _walk_json_for_hints(json.loads(jm.group(1)), raw_images, hints)
        except ValueError:
            pass
    # Parse __NEXT_DATA__ (MakerWorld, Thangs, etc.)
    nm = NEXTDATA_RE.search(body)
    if nm:
        try:
            _walk_json_for_hints(json.loads(nm.group(1)), raw_images, hints)
        except ValueError:
            pass

    # Inline <img> tags + CDN image URLs
    for im in IMG_RE.finditer(body):
        raw_images.append(im.group(1))
    if len(raw_images) < 6:
        for cm in CDN_IMG_RE.finditer(body):
            raw_images.append(cm.group(0))
            if len(raw_images) >= 30:
                break

    # Deduplicate images cleanly
    images: List[str] = []
    seen_img = set()
    for candidate in raw_images:
        clean = _good_image(candidate, url)
        if clean and clean not in seen_img:
            seen_img.add(clean)
            images.append(clean)
            if len(images) >= 16:
                break

    title_raw = meta.get("og:title") or meta.get("twitter:title") or hints.get("title") or ""
    if not title_raw:
        tm = TITLE_RE.search(body)
        if tm:
            title_raw = tm.group(1)
    title = _clean_title(title_raw) or fallback_title
    desc = html.unescape(meta.get("og:description") or meta.get("description") or "").strip()[:400]

    text_metrics = _guess_metrics_from_text(f"{title} {desc}")
    est_dur = hints.get("est_duration_min") or text_metrics.get("est_duration_min")
    est_g = hints.get("est_filament_g") or text_metrics.get("est_filament_g")
    mat = text_metrics.get("material")

    return {
        "source_url": url,
        "title": title,
        "description": desc,
        "image_url": images[0] if images else None,
        "images": images,
        "est_duration_min": est_dur,
        "est_filament_g": est_g,
        "material": mat,
        "warning": None if images else "No preview image detected automatically — you can paste one manually.",
    }
