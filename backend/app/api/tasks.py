import json
from datetime import datetime, timezone, date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import Session, select, col
from app.database import get_session
from app.models import (
    Task, TaskCreate, TaskUpdate, TaskRead, Project, ProjectRead, 
    User, SyncBatchRequest, SyncBatchResponse, CommentCreate
)
from app.api.deps import get_current_user

router = APIRouter(prefix="/tasks", tags=["tasks"])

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
    current_user: User = Depends(get_current_user)
):
    query = select(Task).where(Task.user_id == current_user.id)

    if project_id is not None:
        query = query.where(Task.project_id == project_id)
    if priority:
        query = query.where(Task.priority == priority)
    if status:
        query = query.where(Task.status == status)
    if assignee_id is not None:
        query = query.where(Task.assignee_id == assignee_id)
    if is_completed is not None:
        query = query.where(Task.is_completed == is_completed)

    today_str = date.today().isoformat()
    if view == "today":
        query = query.where(Task.is_completed == False).where(
            (Task.due_date != None) & (Task.due_date <= today_str)
        )
    elif view == "upcoming":
        query = query.where(Task.is_completed == False).where(
            (Task.due_date != None) & (Task.due_date > today_str)
        )
    elif view == "completed":
        query = query.where(Task.is_completed == True)

    if search:
        search_pattern = f"%{search.strip().lower()}%"
        query = query.where(
            (col(Task.title).ilike(search_pattern)) | 
            (col(Task.description).ilike(search_pattern)) |
            (col(Task.tags).ilike(search_pattern)) |
            (col(Task.assignee_name).ilike(search_pattern))
        )

    query = query.order_by(Task.is_completed.asc(), Task.order_index.asc(), Task.due_date.asc(), Task.id.desc())
    tasks = session.exec(query).all()
    return tasks

@router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
def create_task(
    task_in: TaskCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    if task_in.project_id:
        proj = session.get(Project, task_in.project_id)
        if not proj or proj.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid project_id")

    task = Task(
        user_id=current_user.id,
        project_id=task_in.project_id,
        title=task_in.title.strip(),
        description=task_in.description,
        priority=task_in.priority or "medium",
        status=task_in.status or "todo",
        is_completed=task_in.status == "done",
        due_date=task_in.due_date,
        due_time=task_in.due_time,
        reminder_at=task_in.reminder_at,
        tags=task_in.tags or "",
        subtasks_json=task_in.subtasks_json or "[]",
        comments_json=task_in.comments_json or "[]",
        assignee_id=task_in.assignee_id,
        assignee_name=task_in.assignee_name,
        order_index=task_in.order_index or 0,
    )
    session.add(task)
    session.commit()
    session.refresh(task)
    return task

@router.get("/{task_id}", response_model=TaskRead)
def get_task(
    task_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    task = session.get(Task, task_id)
    if not task or task.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return task

@router.put("/{task_id}", response_model=TaskRead)
def update_task(
    task_id: int,
    task_in: TaskUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    task = session.get(Task, task_id)
    if not task or task.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    if task_in.title is not None:
        task.title = task_in.title.strip()
    if task_in.description is not None:
        task.description = task_in.description
    if task_in.project_id is not None:
        if task_in.project_id != 0:
            proj = session.get(Project, task_in.project_id)
            if not proj or proj.user_id != current_user.id:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid project_id")
            task.project_id = task_in.project_id
        else:
            task.project_id = None
    if task_in.priority is not None:
        task.priority = task_in.priority
    if task_in.status is not None:
        task.status = task_in.status
        if task_in.status == "done":
            task.is_completed = True
            task.completed_at = datetime.now(timezone.utc)
    if task_in.is_completed is not None:
        task.is_completed = task_in.is_completed
        if task_in.is_completed:
            task.completed_at = datetime.now(timezone.utc)
            task.status = "done"
        else:
            task.completed_at = None
            if task.status == "done":
                task.status = "todo"
    if task_in.due_date is not None:
        task.due_date = task_in.due_date
    if task_in.due_time is not None:
        task.due_time = task_in.due_time
    if task_in.reminder_at is not None:
        task.reminder_at = task_in.reminder_at
    if task_in.tags is not None:
        task.tags = task_in.tags
    if task_in.subtasks_json is not None:
        task.subtasks_json = task_in.subtasks_json
    if task_in.comments_json is not None:
        task.comments_json = task_in.comments_json
    if task_in.assignee_id is not None:
        task.assignee_id = task_in.assignee_id
    if task_in.assignee_name is not None:
        task.assignee_name = task_in.assignee_name
    if task_in.order_index is not None:
        task.order_index = task_in.order_index

    task.updated_at = datetime.now(timezone.utc)
    session.add(task)
    session.commit()
    session.refresh(task)
    return task

@router.post("/{task_id}/toggle", response_model=TaskRead)
def toggle_task_completed(
    task_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    task = session.get(Task, task_id)
    if not task or task.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    task.is_completed = not task.is_completed
    if task.is_completed:
        task.completed_at = datetime.now(timezone.utc)
        task.status = "done"
    else:
        task.completed_at = None
        task.status = "todo"

    task.updated_at = datetime.now(timezone.utc)
    session.add(task)
    session.commit()
    session.refresh(task)
    return task

# Slack-like real-time comment addition
@router.post("/{task_id}/comments", response_model=TaskRead)
def add_task_comment(
    task_id: int,
    comment_in: CommentCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    task = session.get(Task, task_id)
    if not task or task.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    try:
        comments = json.loads(task.comments_json or "[]")
    except Exception:
        comments = []

    new_comment = {
        "id": datetime.now(timezone.utc).timestamp(),
        "user_id": current_user.id,
        "username": current_user.username,
        "avatar_color": current_user.avatar_color or "#06b6d4",
        "avatar_emoji": current_user.avatar_emoji or "🦊",
        "text": comment_in.text.strip(),
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    comments.append(new_comment)
    task.comments_json = json.dumps(comments)
    task.updated_at = datetime.now(timezone.utc)

    session.add(task)
    session.commit()
    session.refresh(task)
    return task

@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    task = session.get(Task, task_id)
    if not task or task.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    session.delete(task)
    session.commit()
    return None

# Offline-first batch sync
@router.post("/sync", response_model=SyncBatchResponse)
def sync_offline_mutations(
    payload: SyncBatchRequest,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    for created in payload.created_tasks:
        new_task = Task(
            user_id=current_user.id,
            project_id=created.project_id,
            title=created.title.strip(),
            description=created.description,
            priority=created.priority or "medium",
            status=created.status or "todo",
            is_completed=created.status == "done",
            due_date=created.due_date,
            due_time=created.due_time,
            reminder_at=created.reminder_at,
            tags=created.tags or "",
            subtasks_json=created.subtasks_json or "[]",
            comments_json=created.comments_json or "[]",
            assignee_id=created.assignee_id,
            assignee_name=created.assignee_name,
            order_index=created.order_index or 0,
        )
        session.add(new_task)

    for update_data in payload.updated_tasks:
        tid = update_data.get("id")
        if not tid:
            continue
        task = session.get(Task, tid)
        if task and task.user_id == current_user.id:
            for field in [
                "title", "description", "priority", "status", "is_completed", 
                "due_date", "due_time", "reminder_at", "tags", "subtasks_json", 
                "comments_json", "assignee_id", "assignee_name", "project_id"
            ]:
                if field in update_data:
                    setattr(task, field, update_data[field])
            if update_data.get("is_completed"):
                task.completed_at = datetime.now(timezone.utc)
                task.status = "done"
            elif update_data.get("is_completed") is False:
                task.completed_at = None
                if task.status == "done":
                    task.status = "todo"
            task.updated_at = datetime.now(timezone.utc)
            session.add(task)

    for del_id in payload.deleted_task_ids:
        task = session.get(Task, del_id)
        if task and task.user_id == current_user.id:
            session.delete(task)

    session.commit()

    all_tasks = session.exec(
        select(Task).where(Task.user_id == current_user.id).order_by(Task.is_completed.asc(), Task.order_index.asc(), Task.id.desc())
    ).all()

    all_projects = session.exec(
        select(Project).where(Project.user_id == current_user.id)
    ).all()
    project_reads = [
        ProjectRead(
            id=p.id,
            name=p.name,
            color=p.color,
            icon=p.icon,
            description=p.description,
            created_at=p.created_at,
            updated_at=p.updated_at,
            task_count=0
        ) for p in all_projects
    ]

    return SyncBatchResponse(
        tasks=all_tasks,
        projects=project_reads,
        synced_at=datetime.now(timezone.utc)
    )
