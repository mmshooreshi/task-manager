from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select, func
from app.database import get_session
from app.models import Project, ProjectCreate, ProjectUpdate, ProjectRead, Task, User
from app.api.deps import get_current_user

router = APIRouter(prefix="/projects", tags=["projects"])

@router.get("", response_model=List[ProjectRead])
def list_projects(
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    projects = session.exec(select(Project).where(Project.user_id == current_user.id)).all()
    results: List[ProjectRead] = []
    
    for p in projects:
        # Count pending tasks in this project
        task_count = session.exec(
            select(func.count(Task.id)).where(
                Task.project_id == p.id,
                Task.user_id == current_user.id,
                Task.is_completed == False
            )
        ).one()
        
        results.append(
            ProjectRead(
                id=p.id,
                name=p.name,
                color=p.color,
                icon=p.icon,
                description=p.description,
                task_count=task_count,
                created_at=p.created_at,
                updated_at=p.updated_at
            )
        )
    return results

@router.post("", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
def create_project(
    project_in: ProjectCreate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    project = Project(
        user_id=current_user.id,
        name=project_in.name.strip(),
        color=project_in.color or "#6366f1",
        icon=project_in.icon or "folder",
        description=project_in.description
    )
    session.add(project)
    session.commit()
    session.refresh(project)
    return ProjectRead(
        id=project.id,
        name=project.name,
        color=project.color,
        icon=project.icon,
        description=project.description,
        task_count=0,
        created_at=project.created_at,
        updated_at=project.updated_at
    )

@router.put("/{project_id}", response_model=ProjectRead)
def update_project(
    project_id: int,
    project_in: ProjectUpdate,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    project = session.get(Project, project_id)
    if not project or project.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    if project_in.name is not None:
        project.name = project_in.name.strip()
    if project_in.color is not None:
        project.color = project_in.color
    if project_in.icon is not None:
        project.icon = project_in.icon
    if project_in.description is not None:
        project.description = project_in.description
    
    project.updated_at = datetime.now(timezone.utc)
    session.add(project)
    session.commit()
    session.refresh(project)

    task_count = session.exec(
        select(func.count(Task.id)).where(
            Task.project_id == project.id,
            Task.user_id == current_user.id,
            Task.is_completed == False
        )
    ).one()

    return ProjectRead(
        id=project.id,
        name=project.name,
        color=project.color,
        icon=project.icon,
        description=project.description,
        task_count=task_count,
        created_at=project.created_at,
        updated_at=project.updated_at
    )

@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project(
    project_id: int,
    session: Session = Depends(get_session),
    current_user: User = Depends(get_current_user)
):
    project = session.get(Project, project_id)
    if not project or project.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    # Clear project_id from tasks inside this project
    tasks = session.exec(select(Task).where(Task.project_id == project.id)).all()
    for t in tasks:
        t.project_id = None
        session.add(t)

    session.delete(project)
    session.commit()
    return None
