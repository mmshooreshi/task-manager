import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, SQLModel, create_engine
from sqlalchemy.pool import StaticPool
from app.main import app
from app.database import get_session

# In-memory SQLite for tests with StaticPool to share connection
test_engine = create_engine(
    "sqlite:///:memory:",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)

def override_get_session():
    with Session(test_engine) as session:
        yield session

app.dependency_overrides[get_session] = override_get_session

@pytest.fixture(autouse=True)
def setup_db():
    SQLModel.metadata.create_all(test_engine)
    yield
    SQLModel.metadata.drop_all(test_engine)

@pytest.fixture
def client():
    return TestClient(app)

def test_health_check(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"

def test_spa_serve(client):
    response = client.get("/")
    assert response.status_code == 200
    assert "WANDOS Tasks" in response.text

def test_register_and_login(client):
    # 1. Register
    reg_resp = client.post("/api/auth/register", json={
        "email": "test@example.com",
        "username": "testuser",
        "password": "SecurePassword123!"
    })
    assert reg_resp.status_code == 201
    data = reg_resp.json()
    assert "access_token" in data
    assert data["user"]["email"] == "test@example.com"
    token = data["access_token"]

    # 2. Login with email
    login_resp = client.post("/api/auth/login", json={
        "username_or_email": "test@example.com",
        "password": "SecurePassword123!"
    })
    assert login_resp.status_code == 200
    assert "access_token" in login_resp.json()

    # 3. /me
    me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.json()["username"] == "testuser"

def test_tasks_crud_and_sync(client):
    # Register user
    reg_resp = client.post("/api/auth/register", json={
        "email": "taskuser@example.com",
        "username": "taskuser",
        "password": "Password123!"
    })
    token = reg_resp.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Verify default projects were created
    proj_resp = client.get("/api/projects", headers=headers)
    assert proj_resp.status_code == 200
    projects = proj_resp.json()
    assert len(projects) >= 2 # Inbox & Work
    inbox_id = projects[0]["id"]

    # Create task
    task_resp = client.post("/api/tasks", headers=headers, json={
        "title": "Buy groceries",
        "description": "Milk, eggs, coffee",
        "priority": "high",
        "project_id": inbox_id,
        "due_date": "2026-12-01"
    })
    assert task_resp.status_code == 201
    task_id = task_resp.json()["id"]
    assert task_resp.json()["title"] == "Buy groceries"
    assert task_resp.json()["is_completed"] is False

    # Toggle task
    toggle_resp = client.post(f"/api/tasks/{task_id}/toggle", headers=headers)
    assert toggle_resp.status_code == 200
    assert toggle_resp.json()["is_completed"] is True
    assert toggle_resp.json()["status"] == "done"

    # Test Offline Batch Sync
    sync_resp = client.post("/api/tasks/sync", headers=headers, json={
        "created_tasks": [
            {"title": "Offline Task 1", "priority": "urgent"}
        ],
        "updated_tasks": [
            {"id": task_id, "title": "Buy groceries and snacks"}
        ],
        "deleted_task_ids": []
    })
    assert sync_resp.status_code == 200
    sync_data = sync_resp.json()
    assert len(sync_data["tasks"]) == 2
    titles = [t["title"] for t in sync_data["tasks"]]
    assert "Offline Task 1" in titles
    assert "Buy groceries and snacks" in titles
