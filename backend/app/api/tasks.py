import json
from datetime import datetime, timezone, date
from typing import Any, Dict, Iterable, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlmodel import Session, select, col
from app.database import get_session
from app.models import (
    Task, TaskCreate, TaskUpdate, TaskRead, Project, TaskAssignee,
    User, SyncBatchRequest, SyncBatchResponse, CommentCreate,
)
from app.api.deps import get_current_user
from app.api.projects import visible_project_reads
from app.core.permissions import (
    RANK, accessible_projects, is_admin, require, task_assignee_ids, task_role,
)
from app.core.workspace import audit, is_demo_mode

router = APIRouter(prefix="/tasks", tags=["tasks"])

PRIORITIES = {"low", "medium", "high", "urgent"}
STATUSES = {"backlog", "todo", "in_progress", "review", "done"}
SIMPLE_FIELDS = ["title", "description", "priority", "status", "due_date", "due_time",
                 "reminder_at", "tags", "subtasks_json", "comments_json", "order_index"]


def now() -> datetime:
    return datetime.now(timezone.utc)


def to_read(task: Task, assignees: List[int], role: Optional[str]) -> TaskRead:
    data = task.model_dump()
    data["assignee_ids"] = assignees
    data["can_edit"] = RANK.get(role, 0) >= RANK["editor"]
    return TaskRead(**data)


def visible_tasks(session: Session, user: User) -> List[TaskRead]:
    demo = is_demo_mode(session)
    roles = accessible_projects(session, user)
    if is_admin(user):
        tasks = session.exec(select(Task).where(Task.is_demo == demo)).all()  # noqa: E712
    else:
        mine = {a.task_id for a in session.exec(select(TaskAssignee).where(TaskAssignee.user_id == user.id)).all()}
        q = select(Task).where(
            Task.is_demo == demo,  # noqa: E712
            (col(Task.project_id).in_(list(roles.keys()) or [-1]))
            | ((Task.project_id == None) & ((Task.user_id == user.id) | (col(Task.id).in_(list(mine) or [-1]))))  # noqa: E711
        )
        tasks = session.exec(q).all()
    assignees = task_assignee_ids(session, [t.id for t in tasks])
    out = []
    for t in tasks:
        role = task_role(session, user, t, roles, assignees.get(t.id, []))
        if role:
            out.append(to_read(t, assignees.get(t.id, []), role))
    out.sort(key=lambda t: (t.is_completed, t.order_index, t.due_date or "9999", -t.id))
    return out


def _load(session: Session, user: User, task_id: int, needed: str):
    task = session.get(Task, task_id)
    if not task:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
    role = task_role(session, user, task)
    require(role, needed, "task")
    return task, role


def _check_project(session: Session, user: User, project_id: Optional[int]) -> None:
    if not project_id:
        if user.role == "viewer":
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Viewers can't create tasks.")
        return
    proj = session.get(Project, project_id)
    if not proj:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid project_id")
    role = accessible_projects(session, user).get(project_id)
    if RANK.get(role, 0) < RANK["editor"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't add tasks to that project.")


def set_assignees(session: Session, task: Task, ids: List[int]) -> List[int]:
    clean: List[int] = []
    for uid in ids:
        if uid in clean:
            continue
        u = session.get(User, uid)
        if u and u.is_active:
            clean.append(uid)
    for a in session.exec(select(TaskAssignee).where(TaskAssignee.task_id == task.id)).all():
        if a.user_id not in clean:
            session.delete(a)
    existing = {a.user_id for a in session.exec(select(TaskAssignee).where(TaskAssignee.task_id == task.id)).all()}
    for uid in clean:
        if uid not in existing:
            session.add(TaskAssignee(task_id=task.id, user_id=uid))
    task.assignee_id = clean[0] if clean else None
    first = session.get(User, clean[0]) if clean else None
    task.assignee_name = (first.display_name or first.username) if first else None
    return clean


def _apply_status(task: Task, status_value: Optional[str], completed: Optional[bool]) -> None:
    if status_value is not None:
        if status_value not in STATUSES:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Unknown status {status_value}")
        task.status = status_value
        task.is_completed = status_value == "done"
        task.completed_at = now() if task.is_completed else None
    if completed is not None:
        task.is_completed = completed
        if completed:
            task.completed_at = task.completed_at or now()
            task.status = "done"
        else:
            task.completed_at = None
            if task.status == "done":
                task.status = "todo"


def _wanted_assignees(data: Dict[str, Any]) -> Optional[List[int]]:
    if data.get("assignee_ids") is not None:
        return [int(x) for x in data["assignee_ids"]]
    if "assignee_id" in data:
        return [int(data["assignee_id"])] if data["assignee_id"] else []
    return None


def _notify_assigned(actor: User, task: Task, recipient_ids: Iterable[int]) -> None:
    from app.core.push_service import dispatch_push_async
    actor_name = actor.display_name or actor.username
    for uid in recipient_ids:
        if uid and uid != actor.id:
            dispatch_push_async(
                {
                    "title": f"📌 Task Assigned by {actor_name}",
                    "body": task.title,
                    "tag": f"wandos-task-{task.id}",
                    "url": "/",
                    "renotify": True,
                },
                user_id=uid,
                require_tasks=True,
            )


def _create(session: Session, user: User, task_in: TaskCreate) -> Task:
    _check_project(session, user, task_in.project_id)
    if (task_in.priority or "medium") not in PRIORITIES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown priority")
    if not task_in.title.strip():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Title is required")
    task = Task(
        user_id=user.id, project_id=task_in.project_id, title=task_in.title.strip(),
        description=task_in.description, priority=task_in.priority or "medium",
        due_date=task_in.due_date, due_time=task_in.due_time, reminder_at=task_in.reminder_at,
        tags=task_in.tags or "", subtasks_json=task_in.subtasks_json or "[]",
        comments_json=task_in.comments_json or "[]", order_index=task_in.order_index or 0,
        is_demo=is_demo_mode(session),
    )
    _apply_status(task, task_in.status or "todo", None)
    session.add(task)
    session.flush()
    wanted = _wanted_assignees(task_in.model_dump(exclude_unset=True))
    if wanted:
        set_assignees(session, task, wanted)
        _notify_assigned(user, task, wanted)
    return task


def _update(session: Session, user: User, task: Task, data: Dict[str, Any]) -> None:
    changes: List[str] = []
    for field in SIMPLE_FIELDS:
        if field in data and data[field] is not None:
            value = data[field]
            if field == "title":
                value = str(value).strip() or task.title
            if field == "priority" and value not in PRIORITIES:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown priority")
            if field == "status":
                continue
            old_val = getattr(task, field)
            if old_val != value:
                if field in ("subtasks_json", "comments_json", "description"):
                    changes.append(f"{field.replace('_json', '')} updated")
                else:
                    changes.append(f"{field}: {old_val or '-'} -> {value or '-'}")
            setattr(task, field, value)
    if "project_id" in data and data["project_id"] is not None:
        new_pid = data["project_id"] or None
        if new_pid != task.project_id:
            _check_project(session, user, new_pid)
            changes.append(f"project: {task.project_id} -> {new_pid}")
            task.project_id = new_pid
    old_status, old_done = task.status, task.is_completed
    _apply_status(task, data.get("status"), data.get("is_completed"))
    if task.status != old_status:
        changes.append(f"status: {old_status} -> {task.status}")
    elif task.is_completed != old_done:
        changes.append(f"completed: {old_done} -> {task.is_completed}")
    wanted = _wanted_assignees(data)
    if wanted is not None:
        prev_ids = set(task_assignee_ids(session, [task.id]).get(task.id, []))
        set_assignees(session, task, wanted)
        changes.append(f"assignees={wanted}")
        newly_added = [uid for uid in wanted if uid not in prev_ids]
        if newly_added:
            _notify_assigned(user, task, newly_added)
    task.updated_at = now()
    session.add(task)
    if changes:
        audit(session, user, "task.update", "task", task.id, f"{task.title} ({', '.join(changes[:6])})", commit=False)


def _read_one(session: Session, user: User, task: Task) -> TaskRead:
    session.refresh(task)
    assignees = task_assignee_ids(session, [task.id])[task.id]
    return to_read(task, assignees, task_role(session, user, task, assignees=assignees))


@router.get("", response_model=List[TaskRead])
def list_tasks(
    project_id: Optional[int] = Query(None),
    priority: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    assignee_id: Optional[int] = Query(None),
    is_completed: Optional[bool] = Query(None),
    view: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    tasks = visible_tasks(session, current_user)
    today = date.today().isoformat()

    def keep(t: TaskRead) -> bool:
        if project_id is not None and t.project_id != project_id:
            return False
        if priority and t.priority != priority:
            return False
        if status and t.status != status:
            return False
        if assignee_id is not None and assignee_id not in t.assignee_ids:
            return False
        if is_completed is not None and t.is_completed != is_completed:
            return False
        if view == "today" and (t.is_completed or not t.due_date or t.due_date > today):
            return False
        if view == "upcoming" and (t.is_completed or not t.due_date or t.due_date <= today):
            return False
        if view == "completed" and not t.is_completed:
            return False
        if view == "mine" and current_user.id not in t.assignee_ids:
            return False
        if search:
            q = search.strip().lower()
            hay = " ".join(filter(None, [t.title, t.description, t.tags, t.assignee_name])).lower()
            if q not in hay:
                return False
        return True

    return [t for t in tasks if keep(t)]


@router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
def create_task(task_in: TaskCreate, session: Session = Depends(get_session),
                current_user: User = Depends(get_current_user)):
    task = _create(session, current_user, task_in)
    audit(session, current_user, "task.create", "task", task.id, f"{task.title} [{task.status}/{task.priority}]", commit=False)
    session.commit()
    return _read_one(session, current_user, task)


@router.get("/{task_id}", response_model=TaskRead)
def get_task(task_id: int, session: Session = Depends(get_session),
             current_user: User = Depends(get_current_user)):
    task, _ = _load(session, current_user, task_id, "viewer")
    return _read_one(session, current_user, task)


@router.put("/{task_id}", response_model=TaskRead)
def update_task(task_id: int, task_in: TaskUpdate, session: Session = Depends(get_session),
                current_user: User = Depends(get_current_user)):
    task, _ = _load(session, current_user, task_id, "editor")
    _update(session, current_user, task, task_in.model_dump(exclude_unset=True))
    session.commit()
    return _read_one(session, current_user, task)


@router.post("/{task_id}/toggle", response_model=TaskRead)
def toggle_task_completed(task_id: int, session: Session = Depends(get_session),
                          current_user: User = Depends(get_current_user)):
    task, _ = _load(session, current_user, task_id, "editor")
    old_done = task.is_completed
    _apply_status(task, None, not task.is_completed)
    task.updated_at = now()
    session.add(task)
    audit(session, current_user, "task.toggle", "task", task.id, f"{task.title} (done: {old_done} -> {task.is_completed})", commit=False)
    session.commit()
    return _read_one(session, current_user, task)


@router.post("/{task_id}/comments", response_model=TaskRead)
def add_task_comment(task_id: int, comment_in: CommentCreate, session: Session = Depends(get_session),
                     current_user: User = Depends(get_current_user)):
    task, _ = _load(session, current_user, task_id, "viewer")  # viewers may comment
    text = comment_in.text.strip()
    if not text:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Comment is empty")
    try:
        comments = json.loads(task.comments_json or "[]")
    except ValueError:
        comments = []
    comments.append({
        "id": now().timestamp(),
        "user_id": current_user.id,
        "username": current_user.display_name or current_user.username,
        "avatar_color": current_user.avatar_color or "#06b6d4",
        "avatar_emoji": current_user.avatar_emoji or "🦊",
        "text": text,
        "created_at": now().isoformat(),
    })
    task.comments_json = json.dumps(comments)
    task.updated_at = now()
    session.add(task)
    audit(session, current_user, "task.comment", "task", task.id, f"{task.title}: {text[:80]}", commit=False)
    session.commit()
    return _read_one(session, current_user, task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(task_id: int, session: Session = Depends(get_session),
                current_user: User = Depends(get_current_user)):
    task, _ = _load(session, current_user, task_id, "editor")
    title = task.title
    for a in session.exec(select(TaskAssignee).where(TaskAssignee.task_id == task.id)).all():
        session.delete(a)
    session.delete(task)
    audit(session, current_user, "task.delete", "task", task_id, title, commit=False)
    session.commit()
    return None


class TaskReorderItem(BaseModel):
    id: int
    status: Optional[str] = None
    is_completed: Optional[bool] = None
    order_index: int


class TaskReorderRequest(BaseModel):
    items: List[TaskReorderItem]


@router.post("/reorder", response_model=List[TaskRead])
def reorder_tasks(
    payload: TaskReorderRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user),
):
    """Atomically apply sequential column order_index and status updates from drag-and-drop."""
    updated_tasks: List[Task] = []
    for item in payload.items:
        task = session.get(Task, item.id)
        if not task or RANK.get(task_role(session, current_user, task), 0) < RANK["editor"]:
            continue
        changed = False
        if task.order_index != item.order_index:
            task.order_index = item.order_index
            changed = True
        if item.status is not None or item.is_completed is not None:
            old_status, old_done = task.status, task.is_completed
            _apply_status(task, item.status, item.is_completed)
            if task.status != old_status or task.is_completed != old_done:
                changed = True
        if changed:
            task.updated_at = now()
            session.add(task)
            updated_tasks.append(task)
    if updated_tasks:
        audit(
            session,
            current_user,
            "task.reorder",
            "task",
            updated_tasks[0].id,
            f"reordered {len(updated_tasks)} cards",
            commit=False,
        )
        session.commit()
    return [_read_one(session, current_user, t) for t in updated_tasks]


@router.post("/sync", response_model=SyncBatchResponse)
def sync_offline_mutations(payload: SyncBatchRequest, session: Session = Depends(get_session),
                           current_user: User = Depends(get_current_user)):
    """Apply queued offline changes. Anything the user isn't allowed to do is skipped."""
    for created in payload.created_tasks:
        try:
            _create(session, current_user, created)
        except HTTPException:
            continue
    for data in payload.updated_tasks:
        tid = data.get("id")
        task = session.get(Task, tid) if tid else None
        if not task or RANK.get(task_role(session, current_user, task), 0) < RANK["editor"]:
            continue
        try:
            _update(session, current_user, task, data)
        except HTTPException:
            continue
    for del_id in payload.deleted_task_ids:
        task = session.get(Task, del_id)
        if task and RANK.get(task_role(session, current_user, task), 0) >= RANK["editor"]:
            for a in session.exec(select(TaskAssignee).where(TaskAssignee.task_id == task.id)).all():
                session.delete(a)
            session.delete(task)
    session.commit()
    return SyncBatchResponse(
        tasks=visible_tasks(session, current_user),
        projects=visible_project_reads(session, current_user),
        synced_at=now(),
    )
