"""Read-only live status from Bambu Lab printers via Bambu Cloud or local LAN MQTT.

Both modes use MQTT over TLS on port 8883, subscribe to device/<serial>/report,
and ask once for a full snapshot ("pushall") on device/<serial>/request:
  - Cloud mode: connects to us.mqtt.bambulab.com (or cn.mqtt.bambulab.com) as
    user "u_<uid>" with a Bambu Cloud access token. Works from cloud hosting
    (Render, Railway, etc.) and keeps Bambu Handy / Studio cloud active.
  - LAN mode: connects directly to the printer's LAN IP as user "bblp" with
    its 8-character LAN access code (self-signed cert). Requires LAN Only mode
    and the server to be on the same local network.

This module never sends print or motion commands.
"""
import json
import logging
import ssl
import threading
import time
from typing import Any, Dict, Optional

from app.core.bambu_cloud import mqtt_broker_for_region

log = logging.getLogger("wandos.printer")

try:
    import paho.mqtt.client as mqtt
except ImportError:  # pragma: no cover
    mqtt = None

PUSHALL = json.dumps({"pushing": {"sequence_id": "0", "command": "pushall"}})
REFRESH_SECONDS = 300

STATUS_KEYS = [
    "gcode_state", "mc_percent", "mc_remaining_time", "layer_num", "total_layer_num",
    "nozzle_temper", "nozzle_target_temper", "bed_temper", "bed_target_temper", "chamber_temper",
    "subtask_name", "gcode_file", "spd_lvl", "wifi_signal", "print_error", "nozzle_diameter",
]


def _deep_merge(base: Dict[str, Any], new: Dict[str, Any]) -> None:
    for k, v in new.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            _deep_merge(base[k], v)
        else:
            base[k] = v


def summarize(raw: Dict[str, Any]) -> Dict[str, Any]:
    p = raw.get("print", {}) if isinstance(raw, dict) else {}
    out = {k: p.get(k) for k in STATUS_KEYS}
    trays = []
    for unit in (p.get("ams") or {}).get("ams", []) or []:
        for tray in unit.get("tray", []) or []:
            if not tray.get("tray_type"):
                continue
            color = tray.get("tray_color") or ""
            trays.append({
                "unit": unit.get("id"), "slot": tray.get("id"),
                "type": tray.get("tray_type"), "name": tray.get("tray_sub_brands") or tray.get("tray_type"),
                "color": f"#{color[:6]}" if len(color) >= 6 else None,
                "remain": tray.get("remain"),
            })
    out["ams"] = trays
    out["hms_count"] = len(p.get("hms") or [])
    return out


class PrinterLink:
    def __init__(
        self,
        printer_id: int,
        host: str,
        serial: str,
        access_code: str,
        *,
        mode: str = "lan",
        username: Optional[str] = None,
    ):
        self.printer_id = printer_id
        self.mode = mode  # "lan" | "cloud"
        self.host = host
        self.serial = serial
        self.username = username or ("bblp" if mode == "lan" else "")
        self.password = access_code
        self.raw: Dict[str, Any] = {}
        self.connected = False
        self.error: Optional[str] = None
        self.last_update: Optional[float] = None
        self._stop = threading.Event()
        self._client = None
        self._thread = threading.Thread(target=self._run, name=f"printer-{printer_id}", daemon=True)

    def start(self):
        self._thread.start()

    def stop(self):
        self._stop.set()
        if self._client is not None:
            try:
                self._client.disconnect()
            except Exception:
                pass

    def snapshot(self) -> Dict[str, Any]:
        return {
            "connected": self.connected,
            "error": self.error,
            "last_update": self.last_update,
            "status": summarize(self.raw) if self.raw else None,
        }

    def _run(self):
        if mqtt is None:
            self.error = "paho-mqtt is not installed"
            return
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"wandos-{self.printer_id}-{int(time.time())}")
        self._client = client
        client.username_pw_set(self.username, self.password)
        ctx = ssl.create_default_context()
        if self.mode == "lan":
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE  # the printer uses a self-signed certificate
        client.tls_set_context(ctx)
        report, request = f"device/{self.serial}/report", f"device/{self.serial}/request"

        def on_connect(c, userdata, flags, reason_code, properties=None):
            if reason_code == 0:
                self.connected, self.error = True, None
                c.subscribe(report)
                c.publish(request, PUSHALL)
            else:
                self.connected = False
                if str(reason_code) in ("Not authorized", "Bad user name or password"):
                    self.error = (
                        "Bambu Cloud rejected the token: sign in again in Printer settings to refresh it"
                        if self.mode == "cloud"
                        else "Printer refused the login: check the access code and that LAN Only mode is on"
                    )
                else:
                    self.error = str(reason_code)

        def on_disconnect(c, userdata, flags, reason_code, properties=None):
            self.connected = False

        def on_message(c, userdata, msg):
            try:
                data = json.loads(msg.payload)
            except ValueError:
                return
            _deep_merge(self.raw, data)
            self.last_update = time.time()
            try:
                from app.core.print_recorder import record_mqtt_snapshot
                record_mqtt_snapshot(self.printer_id, self.serial, self.raw)
            except Exception as e:
                log.debug("printer %s: recorder hook error: %s", self.printer_id, e)

        client.on_connect, client.on_disconnect, client.on_message = on_connect, on_disconnect, on_message
        last_refresh = time.time()
        while not self._stop.is_set():
            try:
                client.connect(self.host, 8883, keepalive=60)
                client.loop_start()
                while not self._stop.is_set():
                    time.sleep(1)
                    if self.connected and time.time() - last_refresh > REFRESH_SECONDS:
                        client.publish(request, PUSHALL)
                        last_refresh = time.time()
                client.loop_stop()
            except Exception as e:  # unreachable host, TLS error...
                self.connected = False
                self.error = f"Can't reach printer at {self.host}: {e}"
                log.info("printer %s: %s", self.printer_id, self.error)
                try:
                    client.loop_stop()
                except Exception:
                    pass
                self._stop.wait(30)


class PrinterManager:
    def __init__(self):
        self.links: Dict[int, PrinterLink] = {}
        self.lock = threading.Lock()

    def configure(self, printer) -> None:
        """Start, restart or stop the link for one printer row."""
        with self.lock:
            old = self.links.pop(printer.id, None)
            if old:
                old.stop()
            if not (printer.connect_enabled and printer.serial):
                return
            mode = (getattr(printer, "connection_mode", None) or "lan").lower()
            if mode == "cloud":
                uid = (getattr(printer, "cloud_user_id", None) or "").strip()
                token = (getattr(printer, "cloud_token", None) or "").strip()
                if uid and token:
                    mqtt_user = uid if uid.startswith("u_") else f"u_{uid}"
                    broker = mqtt_broker_for_region(getattr(printer, "cloud_region", "global"))
                    link = PrinterLink(
                        printer.id, broker, printer.serial.strip(), token,
                        mode="cloud", username=mqtt_user,
                    )
                    self.links[printer.id] = link
                    link.start()
            elif printer.host and printer.access_code:
                link = PrinterLink(
                    printer.id, printer.host.strip(), printer.serial.strip(), printer.access_code,
                    mode="lan", username="bblp",
                )
                self.links[printer.id] = link
                link.start()

    def remove(self, printer_id: int) -> None:
        with self.lock:
            old = self.links.pop(printer_id, None)
            if old:
                old.stop()

    def status(self, printer_id: int) -> Dict[str, Any]:
        link = self.links.get(printer_id)
        if not link:
            return {"connected": False, "error": None, "last_update": None, "status": None, "enabled": False}
        return {**link.snapshot(), "enabled": True}

    def stop_all(self):
        with self.lock:
            for link in self.links.values():
                link.stop()
            self.links.clear()


printers = PrinterManager()
