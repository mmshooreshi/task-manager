"""Central permission rules.

Workspace roles
  admin   - full access to everything, including the admin panel
  member  - can create projects and edit tasks in projects they can access
  viewer  - read-only everywhere (can still comment)

Project access (effective role on one project)
  owner   - manage the project, its settings and members
  editor  - create / edit / move / delete tasks
  viewer  - read and comment

  * admins are owner everywhere
  * the project's creator is owner
  * explicit membership gives the stored role
  * "team" projects are open to everyone: members get editor, viewers get viewer
  * "private" projects are only visible to admins and explicit members
  * a workspace viewer is always capped at viewer
"""
from typing import Dict, Iterable, List, Optional, Set
from fastapi import HTTPException, status
from sqlmodel import Session, select
from app.core.workspace import is_demo_mode
from app.models import Project, ProjectMember, Task, TaskAssignee, User

RANK = {None: 0, "viewer": 1, "editor": 2, "owner": 3}


def is_admin(user: User) -> bool:
    return user.role == "admin"


def _cap(user: User, role: Optional[str]) -> Optional[str]:
    if role and user.role == "viewer":
        return "viewer"
    return role


def project_role(session: Session, user: User, project: Project,
                 membership: Optional[ProjectMember] = None,
                 membership_loaded: bool = False) -> Optional[str]:
    if is_admin(user):
        return "owner"
    if project.user_id == user.id:
        return _cap(user, "owner")
    if not membership_loaded:
        membership = session.exec(
            select(ProjectMember).where(
                ProjectMember.project_id == project.id, ProjectMember.user_id == user.id
            )
        ).first()
    if membership:
        return _cap(user, membership.role)
    if project.visibility == "team":
        return _cap(user, "editor")
    return None


def accessible_projects(session: Session, user: User, include_archived: bool = True) -> Dict[int, str]:
    """Map of project_id -> effective role for every project the user can see."""
    demo = is_demo_mode(session)
    projects = session.exec(select(Project).where(Project.is_demo == demo)).all()  # noqa: E712
    memberships = {
        m.project_id: m
        for m in session.exec(select(ProjectMember).where(ProjectMember.user_id == user.id)).all()
    }
    result: Dict[int, str] = {}
    for p in projects:
        if p.is_archived and not include_archived:
            continue
        role = project_role(session, user, p, memberships.get(p.id), membership_loaded=True)
        if role:
            result[p.id] = role
    return result


def task_assignee_ids(session: Session, task_ids: Iterable[int]) -> Dict[int, List[int]]:
    ids = list(task_ids)
    out: Dict[int, List[int]] = {i: [] for i in ids}
    if not ids:
        return out
    for a in session.exec(select(TaskAssignee).where(TaskAssignee.task_id.in_(ids))).all():
        out.setdefault(a.task_id, []).append(a.user_id)
    return out


def task_role(session: Session, user: User, task: Task,
              project_roles: Optional[Dict[int, str]] = None,
              assignees: Optional[List[int]] = None) -> Optional[str]:
    if is_admin(user):
        return "owner"
    if task.project_id:
        if project_roles is not None:
            return project_roles.get(task.project_id)
        project = session.get(Project, task.project_id)
        return project_role(session, user, project) if project else None
    # Personal (no project) task: creator and assignees
    if task.user_id == user.id:
        return _cap(user, "owner")
    if assignees is None:
        assignees = task_assignee_ids(session, [task.id]).get(task.id, [])
    if user.id in assignees or task.assignee_id == user.id:
        return _cap(user, "editor")
    return None


def require(role: Optional[str], needed: str, what: str = "this item") -> None:
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"{what.capitalize()} not found")
    if RANK[role] < RANK[needed]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"You need {needed} access to change {what}.",
        )


def can_create_projects(user: User) -> bool:
    return user.role in ("admin", "member")
