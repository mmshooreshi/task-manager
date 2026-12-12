import os
import tempfile

_tmp = tempfile.mkdtemp(prefix="wandos-test-")
os.environ["DATA_DIR"] = _tmp
os.environ["WANDOS_SKIP_MIGRATIONS"] = "1"
os.environ.pop("DATABASE_URL", None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlmodel import Session, SQLModel, create_engine  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402
from app.main import app  # noqa: E402
from app.database import get_session  # noqa: E402

test_engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)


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


@pytest.fixture
def make_user(client):
    """Register a user; the first one becomes admin."""
    def _make(name, password="Password123!"):
        r = client.post("/api/auth/register", json={
            "email": f"{name}@example.com", "username": name, "password": password})
        assert r.status_code == 201, r.text
        data = r.json()
        return {"id": data["user"]["id"], "role": data["user"]["role"],
                "h": {"Authorization": f"Bearer {data['access_token']}"}}
    return _make
