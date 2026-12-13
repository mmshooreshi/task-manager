from datetime import datetime, timezone
from typing import Dict, List, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select, func
from app.database import get_session
from app.models import (
    Project, ProjectCreate, ProjectUpdate, ProjectRead, ProjectMember, ProjectMemberRead,
    Task, TaskAssignee, User, PROJECT_ROLES, PROJECT_VISIBILITY,
)
from app.api.deps import get_current_user
from app.core.permissions import accessible_projects, project_role, require, can_create_projects
from app.core.workspace import audit, is_demo_mode

router = APIRouter(prefix="/projects", tags=["projects"])


class MemberSet(BaseModel):
    user_id: int
    role: str = "editor"


def project_read(session: Session, p: Project, my_role: Optional[str]) -> ProjectRead:
    members = session.exec(select(ProjectMember).where(ProjectMember.project_id == p.id)).all()
    task_count = session.exec(
        select(func.count(Task.id)).where(Task.project_id == p.id, Task.is_completed == False, Task.is_demo == p.is_demo)  # noqa: E712
    ).one()
    return ProjectRead(
        id=p.id, name=p.name, color=p.color, icon=p.icon, description=p.description,
        visibility=p.visibility or "team", is_archived=bool(p.is_archived),
        owner_id=p.user_id, my_role=my_role,
        members=[ProjectMemberRead(user_id=m.user_id, role=m.role) for m in members],
        task_count=task_count, created_at=p.created_at, updated_at=p.updated_at,
    )


def visible_project_reads(session: Session, user: User) -> List[ProjectRead]:
    roles = accessible_projects(session, user)
    if not roles:
        return []
    projects = session.exec(select(Project).where(Project.id.in_(list(roles.keys()))).order_by(Project.id)).all()
    return [project_read(session, p, roles[p.id]) for p in projects]


def _get(session: Session, user: User, project_id: int, needed: str) -> Project:
    project = session.get(Project, project_id)
    if not project:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Project not found")
    require(project_role(session, user, project), needed, "project")
    return project


@router.get("", response_model=List[ProjectRead])
def list_projects(session: Session = Depends(get_session), current_user: User = Depends(get_current_user)):
    return visible_project_reads(session, current_user)


@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    project_in: ProjectCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    if not can_create_projects(current_user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Viewers can't create projects.")
    visibility = project_in.visibility or "team"
    if visibility not in PROJECT_VISIBILITY:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Visibility must be team or private.")
    if not project_in.name.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Project name is required.")
    project = Project(
        user_id=current_user.id, name=project_in.name.strip(),
        color=project_in.color or "#6366f1", icon=project_in.icon or "folder",
        description=project_in.description, visibility=visibility,
        is_demo=is_demo_mode(session),
    )
    session.add(project)
    session.commit()
    session.refresh(project)
    session.add(ProjectMember(project_id=project.id, user_id=current_user.id, role="owner"))
    audit(session, current_user, "project.create", "project", project.id, project.name)
    return project_read(session, project, "owner")


@router.get("/{project_id}", response_model=ProjectRead)
def get_project(project_id: int, session: Session = Depends(get_session),
                current_user: User = Depends(get_current_user)):
    project = _get(session, current_user, project_id, "viewer")
    return project_read(session, project, project_role(session, current_user, project))


@router.put("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int,
    project_in: ProjectUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    project = _get(session, current_user, project_id, "owner")
    changes = []
    if project_in.name is not None and project_in.name.strip() and project_in.name.strip() != project.name:
        changes.append(f"name: {project.name} -> {project_in.name.strip()}")
        project.name = project_in.name.strip()
    if project_in.color is not None and project_in.color != project.color:
        changes.append(f"color: {project.color} -> {project_in.color}")
        project.color = project_in.color
    if project_in.icon is not None and project_in.icon != project.icon:
        changes.append(f"icon: {project.icon} -> {project_in.icon}")
        project.icon = project_in.icon
    if project_in.description is not None and project_in.description != project.description:
        changes.append("description updated")
        project.description = project_in.description
    if project_in.visibility is not None:
        if project_in.visibility not in PROJECT_VISIBILITY:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Visibility must be team or private.")
        if project_in.visibility != project.visibility:
            changes.append(f"visibility: {project.visibility} -> {project_in.visibility}")
            project.visibility = project_in.visibility
    if project_in.is_archived is not None and project_in.is_archived != project.is_archived:
        changes.append(f"archived: {project.is_archived} -> {project_in.is_archived}")
        project.is_archived = project_in.is_archived
    project.updated_at = datetime.now(timezone.utc)
    session.add(project)
    if changes:
        audit(session, current_user, "project.update", "project", project.id, ", ".join(changes), commit=False)
    session.commit()
    session.refresh(project)
    return project_read(session, project, project_role(session, current_user, project))


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(project_id: int, session: Session = Depends(get_session),
                   current_user: User = Depends(get_current_user)):
    project = _get(session, current_user, project_id, "owner")
    for t in session.exec(select(Task).where(Task.project_id == project.id)).all():
        t.project_id = None  # tasks fall back to their creator's personal list
        session.add(t)
    for m in session.exec(select(ProjectMember).where(ProjectMember.project_id == project.id)).all():
        session.delete(m)
    session.delete(project)
    audit(session, current_user, "project.delete", "project", project_id, project.name, commit=False)
    session.commit()
    return None


# ---------------- Members ----------------

@router.put("/{project_id}/members", response_model=ProjectRead)
def set_member(project_id: int, body: MemberSet, session: Session = Depends(get_session),
               current_user: User = Depends(get_current_user)):
    project = _get(session, current_user, project_id, "owner")
    if body.role not in PROJECT_ROLES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Role must be owner, editor or viewer.")
    target = session.get(User, body.user_id)
    if not target or not target.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    m = session.exec(select(ProjectMember).where(
        ProjectMember.project_id == project.id, ProjectMember.user_id == body.user_id)).first()
    if m:
        m.role = body.role
    else:
        m = ProjectMember(project_id=project.id, user_id=body.user_id, role=body.role)
    session.add(m)
    audit(session, current_user, "project.member_set", "project", project.id,
          f"{target.username} -> {body.role}", commit=False)
    session.commit()
    return project_read(session, project, project_role(session, current_user, project))


@router.delete("/{project_id}/members/{user_id}", response_model=ProjectRead)
def remove_member(project_id: int, user_id: int, session: Session = Depends(get_session),
                  current_user: User = Depends(get_current_user)):
    project = _get(session, current_user, project_id, "owner")
    m = session.exec(select(ProjectMember).where(
        ProjectMember.project_id == project.id, ProjectMember.user_id == user_id)).first()
    if m:
        session.delete(m)
        audit(session, current_user, "project.member_remove", "project", project.id, str(user_id), commit=False)
        session.commit()
    return project_read(session, project, project_role(session, current_user, project))
