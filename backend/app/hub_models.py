"""Print hub (Bambu P2S documentation) and file library tables."""
from datetime import datetime
from typing import Optional
from sqlmodel import SQLModel, Field
from app.models import utcnow


# ---------------- Print hub ----------------

class PrintProfile(SQLModel, table=True):
    """A preset: filament, process (slicing) or machine settings, as you use them in Bambu Studio."""
    __tablename__ = "print_profile"
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True)
    kind: str = Field(default="filament", index=True)  # filament | process | machine
    material: Optional[str] = None      # PLA, PETG, ABS, ASA, TPU, PA-CF...
    brand: Optional[str] = None
    color: Optional[str] = None         # hex swatch
    nozzle: Optional[str] = "0.4"
    plate: Optional[str] = None         # Textured PEI, Cool Plate SuperTack...
    settings_json: str = "{}"           # {"nozzle_temp": 220, "flow_ratio": 0.98, ...}
    notes: Optional[str] = None         # markdown
    tags: str = ""
    is_favorite: bool = False
    is_demo: bool = Field(default=False, index=True)
    created_by: Optional[int] = Field(default=None, index=True)
    updated_by: Optional[int] = None
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class Procedure(SQLModel, table=True):
    """A documented how-to: calibration, maintenance, workflow, troubleshooting."""
    id: Optional[int] = Field(default=None, primary_key=True)
    title: str = Field(index=True)
    category: str = Field(default="workflow", index=True)
    summary: Optional[str] = None
    body: str = ""                      # markdown
    tags: str = ""
    revision: int = 1
    is_demo: bool = Field(default=False, index=True)
    created_by: Optional[int] = Field(default=None, index=True)
    updated_by: Optional[int] = None
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class ProcedureRevision(SQLModel, table=True):
    __tablename__ = "procedure_revision"
    id: Optional[int] = Field(default=None, primary_key=True)
    procedure_id: int = Field(index=True)
    revision: int
    title: str
    body: str
    edited_by: Optional[int] = None
    created_at: datetime = Field(default_factory=utcnow)


class PrintLog(SQLModel, table=True):
    """One print job and what we learned from it."""
    __tablename__ = "print_log"
    id: Optional[int] = Field(default=None, primary_key=True)
    title: str = Field(index=True)
    printed_on: Optional[str] = None    # YYYY-MM-DD
    printer_id: Optional[int] = Field(default=None, index=True)
    outcome: str = Field(default="success", index=True)  # success | partial | failed | in_progress
    rating: Optional[int] = None        # 1..5
    filament_profile_id: Optional[int] = None
    process_profile_id: Optional[int] = None
    material: Optional[str] = None
    duration_min: Optional[int] = None
    filament_g: Optional[float] = None
    settings_json: str = "{}"           # overrides used for this print
    issues: Optional[str] = None
    lessons: Optional[str] = None       # markdown
    tags: str = ""
    task_id: Optional[int] = Field(default=None, index=True)
    file_id: Optional[int] = Field(default=None, index=True)
    plan_item_id: Optional[int] = Field(default=None, index=True)
    source: str = Field(default="manual", index=True)       # manual | bambu_mqtt | bambu_cloud
    external_job_id: Optional[str] = Field(default=None, index=True)
    cover_url: Optional[str] = None
    started_at: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    raw_cloud_json: str = "{}"                              # full Bambu Cloud task + MQTT telemetry JSON
    is_demo: bool = Field(default=False, index=True)
    created_by: Optional[int] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class Printer(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    model: str = "P2S"
    connection_mode: str = "lan"        # lan | cloud
    host: Optional[str] = None          # LAN IP
    serial: Optional[str] = None
    access_code: Optional[str] = None   # never sent to clients (LAN)
    cloud_region: str = "global"        # global | cn
    cloud_user_id: Optional[str] = None # Bambu numeric UID (admin-only)
    cloud_token: Optional[str] = None   # never sent to clients (Bambu Cloud JWT)
    connect_enabled: bool = False
    notes: Optional[str] = None
    created_at: datetime = Field(default_factory=utcnow)


# ---------------- File library ----------------

class LibraryFile(SQLModel, table=True):
    """A logical file (e.g. "Bench cable clip") with a history of versions."""
    __tablename__ = "library_file"
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True)
    description: Optional[str] = None
    folder: str = Field(default="", index=True)
    tags: str = ""
    kind: str = Field(default="other", index=True)  # stl | 3mf | obj | step | gcode | image | doc | other
    current_version_id: Optional[int] = None
    link_url: Optional[str] = None      # external link instead of an upload (Printables, Onshape...)
    is_demo: bool = Field(default=False, index=True)
    created_by: Optional[int] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class FileVersion(SQLModel, table=True):
    __tablename__ = "file_version"
    id: Optional[int] = Field(default=None, primary_key=True)
    file_id: int = Field(index=True)
    version: int
    filename: str
    stored_name: str                    # path under uploads/
    size: int = 0
    sha256: str = ""
    mime: Optional[str] = None
    thumb_name: Optional[str] = None    # png under uploads/
    note: Optional[str] = None
    uploaded_by: Optional[int] = None
    created_at: datetime = Field(default_factory=utcnow)


class FileLink(SQLModel, table=True):
    """Attach a library file to a task, procedure, profile or print log."""
    __tablename__ = "file_link"
    id: Optional[int] = Field(default=None, primary_key=True)
    file_id: int = Field(index=True)
    target_type: str = Field(index=True)  # task | procedure | profile | print_log
    target_id: int = Field(index=True)
    created_at: datetime = Field(default_factory=utcnow)


# ---------------- Filament Inventory ----------------

class FilamentSpool(SQLModel, table=True):
    """Physical filament spool in stock or loaded inside the AMS."""
    __tablename__ = "filament_spool"
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str = Field(index=True)
    brand: str = ""
    material: str = Field(default="PLA", index=True)
    color_name: str = ""
    color_hex: str = "#94a3b8"
    initial_g: float = 1000.0
    remaining_g: float = 1000.0
    price: Optional[float] = None
    currency: str = "USD"
    purchased_on: Optional[str] = None
    vendor_name: Optional[str] = None
    vendor_phone: Optional[str] = None
    vendor_url: Optional[str] = None
    filament_code: Optional[str] = None   # Bambu filament ID e.g. GFL99 / GFA00
    printer_id: Optional[int] = Field(default=None, index=True)
    ams_unit: Optional[int] = None        # 0 = AMS 1
    ams_slot: Optional[int] = None        # 0..3 = Slot 1..4
    notes: Optional[str] = None
    is_archived: bool = False
    is_demo: bool = Field(default=False, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


# ---------------- Print Planner / Schedule ----------------

class PrintPlanItem(SQLModel, table=True):
    """Planned print job on the team calendar / backlog queue."""
    __tablename__ = "print_plan_item"
    id: Optional[int] = Field(default=None, primary_key=True)
    title: str = Field(index=True)
    group_name: str = Field(default="General", index=True)
    source_url: Optional[str] = None
    image_url: Optional[str] = None
    image_candidates_json: str = "[]"
    scheduled_date: Optional[str] = Field(default=None, index=True)  # YYYY-MM-DD or None (backlog)
    scheduled_time: Optional[str] = None                              # HH:MM
    order_index: int = 0
    status: str = Field(default="planned", index=True)  # planned | printing | printed | postponed | skipped
    postponed_to: Optional[str] = None
    est_duration_min: Optional[int] = None
    est_filament_g: Optional[float] = None
    material: Optional[str] = None
    color_hex: Optional[str] = None
    spool_id: Optional[int] = Field(default=None, index=True)
    printer_id: Optional[int] = Field(default=None, index=True)
    notes: Optional[str] = None
    is_demo: bool = Field(default=False, index=True)
    created_by: Optional[int] = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
