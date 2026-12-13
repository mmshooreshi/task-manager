"""Bambu Lab Cloud HTTP authentication helper (used to obtain a read-only MQTT token).

Passwords are never stored or logged; only the resulting access token and numeric
user ID are returned to the admin so the printer record can connect to Bambu's
cloud MQTT broker (us.mqtt.bambulab.com or cn.mqtt.bambulab.com).
"""
import base64
import json
import ssl
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional

API_HOSTS = {
    "global": "https://api.bambulab.com",
    "cn": "https://api.bambulab.cn",
}

MQTT_HOSTS = {
    "global": "us.mqtt.bambulab.com",
    "cn": "cn.mqtt.bambulab.com",
}

HEADERS = {
    "User-Agent": "bambu_network_agent/01.09.05.01",
    "Content-Type": "application/json",
    "Accept": "application/json",
}


class BambuCloudError(Exception):
    """Raised when Bambu Lab Cloud rejects or fails an auth request."""


def mqtt_broker_for_region(region: str) -> str:
    return MQTT_HOSTS.get((region or "global").lower(), MQTT_HOSTS["global"])


def _api_base(region: str) -> str:
    return API_HOSTS.get((region or "global").lower(), API_HOSTS["global"])


def _http_json(
    method: str,
    url: str,
    payload: Optional[Dict[str, Any]] = None,
    token: Optional[str] = None,
    timeout: int = 15,
) -> Dict[str, Any]:
    headers = dict(HEADERS)
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            result = json.loads(raw) if raw.strip() else {}
            # Some TFA endpoints return the token in a Set-Cookie header.
            if isinstance(result, dict) and not result.get("accessToken"):
                for cookie in resp.headers.get_all("Set-Cookie") or []:
                    if cookie.startswith("token="):
                        result["accessToken"] = cookie.split("=", 1)[1].split(";", 1)[0]
            return result if isinstance(result, dict) else {"data": result}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        msg = f"Bambu Cloud returned HTTP {e.code}"
        try:
            err = json.loads(raw)
            detail = err.get("error") or err.get("message") or err.get("errorMessage")
            if detail:
                msg = str(detail)
        except ValueError:
            pass
        raise BambuCloudError(msg) from e
    except urllib.error.URLError as e:
        raise BambuCloudError(f"Could not reach Bambu Cloud: {e.reason}") from e


def decode_uid_from_jwt(token: str) -> Optional[str]:
    """Extract the numeric Bambu user ID from a JWT access token without verifying signature."""
    parts = (token or "").strip().split(".")
    if len(parts) < 2:
        return None
    try:
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:
        return None
    for key in ("uid", "userId", "username", "preferred_username", "sub"):
        val = claims.get(key)
        if val is None:
            continue
        s = str(val).strip()
        if s.startswith("u_"):
            s = s[2:]
        if s.isdigit():
            return s
    return None


def fetch_user_id(token: str, region: str = "global") -> Optional[str]:
    """Resolve the Bambu numeric UID via the preference API, falling back to JWT claims."""
    uid = decode_uid_from_jwt(token)
    if uid:
        return uid
    try:
        pref = _http_json("GET", f"{_api_base(region)}/v1/design-user-service/my/preference", token=token)
        val = pref.get("uid")
        if val is not None:
            s = str(val).strip()
            return s[2:] if s.startswith("u_") else s
    except BambuCloudError:
        pass
    return None


def fetch_bound_devices(token: str, region: str = "global") -> List[Dict[str, str]]:
    """Return printers bound to the Bambu Cloud account (serial, name, model)."""
    try:
        data = _http_json("GET", f"{_api_base(region)}/v1/iot-service/api/user/bind", token=token)
    except BambuCloudError:
        return []
    devices = []
    for d in data.get("devices") or []:
        serial = str(d.get("dev_id") or "").strip()
        if not serial:
            continue
        devices.append({
            "serial": serial,
            "name": str(d.get("name") or d.get("dev_product_name") or "Bambu Printer").strip(),
            "model": str(d.get("dev_product_name") or d.get("dev_model_name") or "P2S").strip(),
        })
    return devices


def fetch_tasks(
    token: str,
    region: str = "global",
    device_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> List[Dict[str, Any]]:
    """Fetch print job history from Bambu Lab Cloud."""
    params = f"limit={max(1, min(limit, 100))}&offset={max(0, offset)}"
    if device_id:
        params += f"&deviceId={device_id.strip()}"
    data = _http_json(
        "GET",
        f"{_api_base(region)}/v1/user-service/my/tasks?{params}",
        token=token,
        timeout=20,
    )
    hits = data.get("hits")
    if isinstance(hits, list):
        return [h for h in hits if isinstance(h, dict)]
    return []


def login(
    email: str,
    password: str,
    region: str = "global",
    code: Optional[str] = None,
    tfa_key: Optional[str] = None,
) -> Dict[str, Any]:
    """Authenticate with Bambu Lab Cloud.

    Returns one of:
      - {"status": "ok", "token": ..., "user_id": ..., "devices": [...]}
      - {"status": "verify_code", "message": ...}
      - {"status": "tfa", "tfa_key": ..., "message": ...}
    """
    base = _api_base(region)
    email = email.strip()
    if not email or not password:
        raise BambuCloudError("Email and password are required.")

    if tfa_key and code:
        data = _http_json(
            "POST",
            f"{base}/api/sign-in/tfa",
            payload={"tfaKey": tfa_key, "tfaCode": code.strip()},
        )
    else:
        payload: Dict[str, Any] = {"account": email, "password": password}
        if code:
            payload["code"] = code.strip()
        data = _http_json("POST", f"{base}/v1/user-service/user/login", payload=payload)

    token = (data.get("accessToken") or "").strip()
    if token:
        uid = fetch_user_id(token, region=region)
        if not uid:
            raise BambuCloudError("Signed in, but could not determine your Bambu user ID.")
        return {
            "status": "ok",
            "token": token,
            "user_id": uid,
            "devices": fetch_bound_devices(token, region=region),
        }

    login_type = (data.get("loginType") or "").strip()
    if login_type == "verifyCode":
        # Trigger Bambu to email the 6-digit verification code.
        _http_json(
            "POST",
            f"{base}/v1/user-service/user/sendemail/code",
            payload={"email": email, "type": "codeLogin"},
        )
        return {
            "status": "verify_code",
            "message": "Bambu Lab sent a 6-digit verification code to your email. Enter it below.",
        }

    if login_type == "tfa" or data.get("tfaKey"):
        return {
            "status": "tfa",
            "tfa_key": data.get("tfaKey", ""),
            "message": "Enter the 2FA code from your authenticator app.",
        }

    detail = data.get("message") or data.get("error") or "Login failed. Check your email and password."
    raise BambuCloudError(str(detail))
