"""Read-only live status from Bambu Lab printers over the local network.

The printer runs an MQTT broker on port 8883 (TLS, self-signed certificate).
Log in as user "bblp" with the printer's LAN access code, subscribe to
device/<serial>/report and ask once for a full snapshot ("pushall").
Later messages are partial updates, so they are merged into the snapshot.

This module never sends print or motion commands. On the P2S, status needs
LAN Only mode turned on (Settings > WLAN/General > LAN Only); sending commands
would additionally need Developer Mode, which we deliberately don't use.
"""
import json
import logging
import ssl
import threading
import time
from typing import Any, Dict, Optional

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
    def __init__(self, printer_id: int, host: str, serial: str, access_code: str):
        self.printer_id = printer_id
        self.host, self.serial, self.access_code = host, serial, access_code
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
        client.username_pw_set("bblp", self.access_code)
        ctx = ssl.create_default_context()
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
                self.error = "Printer refused the login: check the access code and that LAN Only mode is on" \
                    if str(reason_code) in ("Not authorized", "Bad user name or password") else str(reason_code)

        def on_disconnect(c, userdata, flags, reason_code, properties=None):
            self.connected = False

        def on_message(c, userdata, msg):
            try:
                data = json.loads(msg.payload)
            except ValueError:
                return
            _deep_merge(self.raw, data)
            self.last_update = time.time()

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
            if printer.connect_enabled and printer.host and printer.serial and printer.access_code:
                link = PrinterLink(printer.id, printer.host, printer.serial, printer.access_code)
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
