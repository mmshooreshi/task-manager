"""Roles, project membership, multi-assignees, settings and audit log.

Revision ID: 0002_roles_admin
"""
from alembic import op
import sqlalchemy as sa

revision = "0002_roles_admin"
down_revision = "0001_legacy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("user") as b:
        b.add_column(sa.Column("display_name", sa.String))
        b.add_column(sa.Column("role", sa.String, nullable=False, server_default="member"))
        b.add_column(sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()))
        b.add_column(sa.Column("status_text", sa.String))
        b.add_column(sa.Column("last_seen_at", sa.DateTime))
        b.create_index("ix_user_role", ["role"])

    with op.batch_alter_table("project") as b:
        b.add_column(sa.Column("visibility", sa.String, nullable=False, server_default="private"))
        b.add_column(sa.Column("is_archived", sa.Boolean, nullable=False, server_default=sa.false()))

    op.create_table(
        "project_member",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("project_id", sa.Integer, nullable=False),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("role", sa.String, nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.UniqueConstraint("project_id", "user_id", name="uq_project_member"),
    )
    op.create_index("ix_project_member_project_id", "project_member", ["project_id"])
    op.create_index("ix_project_member_user_id", "project_member", ["user_id"])

    op.create_table(
        "task_assignee",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("task_id", sa.Integer, nullable=False),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.UniqueConstraint("task_id", "user_id", name="uq_task_assignee"),
    )
    op.create_index("ix_task_assignee_task_id", "task_assignee", ["task_id"])
    op.create_index("ix_task_assignee_user_id", "task_assignee", ["user_id"])

    op.create_table(
        "app_setting",
        sa.Column("key", sa.String, primary_key=True),
        sa.Column("value", sa.String, nullable=False),
    )

    op.create_table(
        "audit_log",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("actor_id", sa.Integer),
        sa.Column("action", sa.String, nullable=False),
        sa.Column("target_type", sa.String),
        sa.Column("target_id", sa.Integer),
        sa.Column("detail", sa.String),
        sa.Column("created_at", sa.DateTime, nullable=False),
    )
    op.create_index("ix_audit_log_actor_id", "audit_log", ["actor_id"])
    op.create_index("ix_audit_log_action", "audit_log", ["action"])
    op.create_index("ix_audit_log_created_at", "audit_log", ["created_at"])

    # Existing data: old projects were private to their creator, so keep them private.
    # Copy single assignees into the new table, and make the oldest user an admin.
    conn = op.get_bind()
    conn.execute(sa.text(
        "INSERT INTO task_assignee (task_id, user_id, created_at) "
        "SELECT id, assignee_id, CURRENT_TIMESTAMP FROM task WHERE assignee_id IS NOT NULL"
    ))
    first = conn.execute(sa.text('SELECT id FROM "user" ORDER BY id LIMIT 1')).first()
    if first:
        conn.execute(sa.text('UPDATE "user" SET role = \'admin\' WHERE id = :id'), {"id": first[0]})


def downgrade() -> None:
    op.drop_table("audit_log")
    op.drop_table("app_setting")
    op.drop_table("task_assignee")
    op.drop_table("project_member")
    with op.batch_alter_table("project") as b:
        b.drop_column("is_archived")
        b.drop_column("visibility")
    with op.batch_alter_table("user") as b:
        b.drop_index("ix_user_role")
        for c in ("last_seen_at", "status_text", "is_active", "role", "display_name"):
            b.drop_column(c)
