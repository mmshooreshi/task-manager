"""move existing seeded starter data into demo mode and default demo_mode to true

Revision ID: 0008_default_demo_mode
Revises: 0007_demo_mode
Create Date: 2026-12-13 07:20:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0008_default_demo_mode'
down_revision = '0007_demo_mode'
branch_labels = None
depends_on = None

TABLES = (
    'project',
    'task',
    'print_profile',
    'procedure',
    'library_file',
    'filament_spool',
    'print_plan_item',
)


def upgrade() -> None:
    conn = op.get_bind()
    existing = conn.execute(
        sa.text("SELECT value FROM app_setting WHERE key = 'demo_mode'")
    ).fetchone()
    if existing is None:
        for tbl in TABLES:
            conn.execute(sa.text(f"UPDATE {tbl} SET is_demo = TRUE WHERE is_demo = FALSE"))
        conn.execute(
            sa.text("UPDATE print_log SET is_demo = TRUE WHERE is_demo = FALSE AND source = 'manual'")
        )
        conn.execute(
            sa.text("INSERT INTO app_setting (key, value) VALUES ('demo_mode', 'true')")
        )


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(sa.text("DELETE FROM app_setting WHERE key = 'demo_mode'"))
