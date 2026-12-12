"""Legacy baseline: the schema of the original app.

Revision ID: 0001_legacy
"""
from alembic import op
import sqlalchemy as sa

revision = "0001_legacy"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "user",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("email", sa.String, nullable=False),
        sa.Column("username", sa.String, nullable=False),
        sa.Column("hashed_password", sa.String, nullable=False),
        sa.Column("avatar_color", sa.String, nullable=False, server_default="#06b6d4"),
        sa.Column("avatar_emoji", sa.String, nullable=False, server_default="🦊"),
        sa.Column("created_at", sa.DateTime, nullable=False),
    )
    op.create_index("ix_user_email", "user", ["email"], unique=True)
    op.create_index("ix_user_username", "user", ["username"], unique=True)

    op.create_table(
        "project",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("name", sa.String, nullable=False),
        sa.Column("color", sa.String, nullable=False),
        sa.Column("icon", sa.String, nullable=False),
        sa.Column("description", sa.String),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
    )
    op.create_index("ix_project_user_id", "project", ["user_id"])
    op.create_index("ix_project_name", "project", ["name"])

    op.create_table(
        "task",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("project_id", sa.Integer),
        sa.Column("title", sa.String, nullable=False),
        sa.Column("description", sa.String),
        sa.Column("priority", sa.String, nullable=False),
        sa.Column("status", sa.String, nullable=False),
        sa.Column("is_completed", sa.Boolean, nullable=False),
        sa.Column("due_date", sa.String),
        sa.Column("due_time", sa.String),
        sa.Column("reminder_at", sa.String),
        sa.Column("tags", sa.String),
        sa.Column("subtasks_json", sa.String),
        sa.Column("comments_json", sa.String),
        sa.Column("assignee_id", sa.Integer),
        sa.Column("assignee_name", sa.String),
        sa.Column("order_index", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
        sa.Column("completed_at", sa.DateTime),
    )
    for col in ("user_id", "project_id", "title", "is_completed", "assignee_id"):
        op.create_index(f"ix_task_{col}", "task", [col])


def downgrade() -> None:
    op.drop_table("task")
    op.drop_table("project")
    op.drop_table("user")
