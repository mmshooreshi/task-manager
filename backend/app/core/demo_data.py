"""Demo dataset seeding, isolation migration, and cleanup utilities."""
import json
from datetime import date, timedelta
from typing import Dict
from sqlmodel import Session, func, select

from app.hub_models import (
    FileLink, FilamentSpool, LibraryFile, PrintLog, PrintPlanItem, PrintProfile,
    Procedure, ProcedureRevision,
)
from app.models import Project, ProjectMember, Task, TaskAssignee, User


def demo_counts(session: Session) -> Dict[str, int]:
    return {
        "projects": int(session.exec(select(func.count(Project.id)).where(Project.is_demo == True)).one()),  # noqa: E712
        "tasks": int(session.exec(select(func.count(Task.id)).where(Task.is_demo == True)).one()),  # noqa: E712
        "profiles": int(session.exec(select(func.count(PrintProfile.id)).where(PrintProfile.is_demo == True)).one()),  # noqa: E712
        "procedures": int(session.exec(select(func.count(Procedure.id)).where(Procedure.is_demo == True)).one()),  # noqa: E712
        "logs": int(session.exec(select(func.count(PrintLog.id)).where(PrintLog.is_demo == True)).one()),  # noqa: E712
        "filaments": int(session.exec(select(func.count(FilamentSpool.id)).where(FilamentSpool.is_demo == True)).one()),  # noqa: E712
        "plan_items": int(session.exec(select(func.count(PrintPlanItem.id)).where(PrintPlanItem.is_demo == True)).one()),  # noqa: E712
        "library_files": int(session.exec(select(func.count(LibraryFile.id)).where(LibraryFile.is_demo == True)).one()),  # noqa: E712
    }


def seed_demo_data(session: Session, actor: User) -> Dict[str, int]:
    """Populate realistic demo records (tagged is_demo=True) if none exist yet."""
    existing = demo_counts(session)
    if sum(existing.values()) > 0:
        return {"already_seeded": 1, **existing}

    today = date.today()
    iso = lambda delta: (today + timedelta(days=delta)).isoformat()

    p_inbox = Project(
        user_id=actor.id, name="Demo · Studio Ops", color="#06b6d4", icon="inbox",
        description="Sample operations & team sprint", visibility="team", is_demo=True,
    )
    p_prints = Project(
        user_id=actor.id, name="Demo · 3D Printing", color="#f97316", icon="printer",
        description="Sample Bambu P2S jobs & calibration", visibility="team", is_demo=True,
    )
    session.add(p_inbox)
    session.add(p_prints)
    session.flush()

    for proj in (p_inbox, p_prints):
        session.add(ProjectMember(project_id=proj.id, user_id=actor.id, role="owner"))

    demo_tasks = [
        Task(
            user_id=actor.id, project_id=p_prints.id, title="Calibrate PETG-CF pressure advance",
            description="Run K-factor test at 255°C on Textured PEI.", priority="high", status="in_progress",
            due_date=iso(1), tags="calibration,petg", is_demo=True, order_index=0,
        ),
        Task(
            user_id=actor.id, project_id=p_prints.id, title="Dry AMS desiccant pods",
            description="Swap silica gel in AMS slots 1-4.", priority="medium", status="todo",
            due_date=iso(2), tags="ams,maintenance", is_demo=True, order_index=1,
        ),
        Task(
            user_id=actor.id, project_id=p_inbox.id, title="Prepare batch enclosures for client demo",
            description="Print 4x snap-fit cases and test tolerances.", priority="urgent", status="review",
            due_date=iso(0), tags="orders,enclosure", is_demo=True, order_index=0,
        ),
        Task(
            user_id=actor.id, project_id=p_inbox.id, title="Update nozzle spare inventory",
            priority="low", status="backlog", tags="parts", is_demo=True, order_index=2,
        ),
        Task(
            user_id=actor.id, project_id=p_prints.id, title="Clean carbon rods & lubricate lead screws",
            priority="medium", status="done", is_completed=True, tags="maintenance", is_demo=True, order_index=0,
        ),
    ]
    for t in demo_tasks:
        session.add(t)

    prof_fil = PrintProfile(
        name="Demo Bambu PLA Matte", kind="filament", material="PLA", brand="Bambu Lab",
        color="#38bdf8", nozzle="0.4", plate="Textured PEI",
        settings_json=json.dumps({"nozzle_temp": 220, "bed_temp": 65, "flow_ratio": 0.98}),
        notes="Crisp matte finish with minimal stringing.", tags="pla,matte", is_favorite=True,
        created_by=actor.id, updated_by=actor.id, is_demo=True,
    )
    prof_proc = PrintProfile(
        name="Demo 0.16mm Structural", kind="process", nozzle="0.4", plate="Textured PEI",
        settings_json=json.dumps({"layer_height": 0.16, "wall_loops": 4, "sparse_infill_density": 25}),
        notes="Strong functional parts profile.", tags="structural,functional",
        created_by=actor.id, updated_by=actor.id, is_demo=True,
    )
    session.add(prof_fil)
    session.add(prof_proc)

    proc = Procedure(
        title="Demo · Cold Pull & Nozzle Cleaning", category="maintenance",
        summary="Step-by-step cold pull routine for 0.4mm hardened steel nozzles.",
        body="1. Heat nozzle to 250°C and feed white PLA.\n2. Cool down to 95°C.\n3. Pull firmly upward to extract debris.",
        tags="nozzle,maintenance", created_by=actor.id, updated_by=actor.id, is_demo=True,
    )
    session.add(proc)

    sp1 = FilamentSpool(
        name="Demo PLA Matte Charcoal", brand="Bambu Lab", material="PLA",
        color_name="Charcoal", color_hex="#1e293b", initial_g=1000, remaining_g=740,
        price=24.99, currency="USD", ams_unit=0, ams_slot=0, is_demo=True,
    )
    sp2 = FilamentSpool(
        name="Demo PETG HF Cyan", brand="Bambu Lab", material="PETG",
        color_name="Cyan", color_hex="#06b6d4", initial_g=1000, remaining_g=520,
        price=26.99, currency="USD", ams_unit=0, ams_slot=1, is_demo=True,
    )
    sp3 = FilamentSpool(
        name="Demo PLA Silk Gold", brand="eSUN", material="PLA Silk",
        color_name="Gold", color_hex="#f59e0b", initial_g=1000, remaining_g=130,
        price=21.50, currency="USD", is_demo=True,
    )
    session.add(sp1)
    session.add(sp2)
    session.add(sp3)
    session.flush()

    log1 = PrintLog(
        title="Demo Gridfinity Organizer 4x2", printed_on=iso(-1), outcome="success", rating=5,
        material="PLA", duration_min=165, filament_g=92.0,
        lessons="Zero warping with 65°C Textured PEI.", tags="gridfinity",
        created_by=actor.id, is_demo=True,
    )
    log2 = PrintLog(
        title="Demo Cable Management Spine", printed_on=iso(-3), outcome="partial", rating=3,
        material="PETG", duration_min=110, filament_g=64.0,
        issues="Slight stringing on overhangs.", lessons="Lower temp by 5°C next time.", tags="desk",
        created_by=actor.id, is_demo=True,
    )
    session.add(log1)
    session.add(log2)

    plans = [
        PrintPlanItem(
            title="Demo Articulated Octopus", group_name="Showcase", scheduled_date=iso(0),
            status="planned", est_duration_min=195, est_filament_g=78, material="PLA",
            color_hex="#38bdf8", spool_id=sp1.id, notes="0.16mm layer height, no supports.",
            created_by=actor.id, is_demo=True,
        ),
        PrintPlanItem(
            title="Demo Desk Headphone Clamp", group_name="Office", scheduled_date=iso(1),
            status="planned", est_duration_min=240, est_filament_g=115, material="PETG",
            color_hex="#06b6d4", spool_id=sp2.id, notes="4 walls, 30% gyroid infill.",
            created_by=actor.id, is_demo=True,
        ),
        PrintPlanItem(
            title="Demo Custom Nozzle Tray", group_name="Workshop", scheduled_date=None,
            status="planned", est_duration_min=75, est_filament_g=42, material="PLA",
            color_hex="#f59e0b", spool_id=sp3.id, created_by=actor.id, is_demo=True,
        ),
    ]
    for pl in plans:
        session.add(pl)

    session.commit()
    return demo_counts(session)


def move_existing_to_demo(session: Session) -> Dict[str, int]:
    """Tag existing non-demo starter/manual rows as is_demo=True so Real Mode starts from zero.

    Preserves Printer configurations and real synced Bambu Cloud / MQTT PrintLogs.
    """
    moved: Dict[str, int] = {}
    for key, model in (
        ("projects", Project),
        ("tasks", Task),
        ("profiles", PrintProfile),
        ("procedures", Procedure),
        ("filaments", FilamentSpool),
        ("plan_items", PrintPlanItem),
        ("library_files", LibraryFile),
    ):
        rows = session.exec(select(model).where(model.is_demo == False)).all()  # noqa: E712
        for r in rows:
            r.is_demo = True
            session.add(r)
        moved[key] = len(rows)

    manual_logs = session.exec(
        select(PrintLog).where(PrintLog.is_demo == False, PrintLog.source == "manual")  # noqa: E712
    ).all()
    for l in manual_logs:
        l.is_demo = True
        session.add(l)
    moved["logs"] = len(manual_logs)

    session.commit()
    return moved


def clear_demo_data(session: Session) -> Dict[str, int]:
    """Remove all is_demo=True rows across tables cleanly."""
    deleted: Dict[str, int] = {}

    demo_tasks = session.exec(select(Task).where(Task.is_demo == True)).all()  # noqa: E712
    for t in demo_tasks:
        for a in session.exec(select(TaskAssignee).where(TaskAssignee.task_id == t.id)).all():
            session.delete(a)
        for fl in session.exec(select(FileLink).where(FileLink.target_type == "task", FileLink.target_id == t.id)).all():
            session.delete(fl)
        session.delete(t)
    deleted["tasks"] = len(demo_tasks)

    demo_projects = session.exec(select(Project).where(Project.is_demo == True)).all()  # noqa: E712
    for p in demo_projects:
        for pm in session.exec(select(ProjectMember).where(ProjectMember.project_id == p.id)).all():
            session.delete(pm)
        session.delete(p)
    deleted["projects"] = len(demo_projects)

    demo_procs = session.exec(select(Procedure).where(Procedure.is_demo == True)).all()  # noqa: E712
    for pr in demo_procs:
        for rev in session.exec(select(ProcedureRevision).where(ProcedureRevision.procedure_id == pr.id)).all():
            session.delete(rev)
        for fl in session.exec(select(FileLink).where(FileLink.target_type == "procedure", FileLink.target_id == pr.id)).all():
            session.delete(fl)
        session.delete(pr)
    deleted["procedures"] = len(demo_procs)

    for key, model, link_type in (
        ("profiles", PrintProfile, "profile"),
        ("logs", PrintLog, "print_log"),
        ("filaments", FilamentSpool, None),
        ("plan_items", PrintPlanItem, None),
        ("library_files", LibraryFile, None),
    ):
        rows = session.exec(select(model).where(model.is_demo == True)).all()  # noqa: E712
        for r in rows:
            if link_type:
                for fl in session.exec(select(FileLink).where(FileLink.target_type == link_type, FileLink.target_id == r.id)).all():
                    session.delete(fl)
            session.delete(r)
        deleted[key] = len(rows)

    session.commit()
    return deleted
