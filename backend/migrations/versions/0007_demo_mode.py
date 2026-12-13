"""add is_demo flag across workspace and print hub tables

Revision ID: 0007_demo_mode
Revises: 0006_planner_filaments
Create Date: 2026-12-13 07:10:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0007_demo_mode'
down_revision = '0006_planner_filaments'
branch_labels = None
depends_on = None

TABLES = (
    'project',
    'task',
    'print_profile',
    'procedure',
    'print_log',
    'library_file',
    'filament_spool',
    'print_plan_item',
)


def upgrade() -> None:
    for tbl in TABLES:
        with op.batch_alter_table(tbl, schema=None) as batch_op:
            batch_op.add_column(sa.Column('is_demo', sa.Boolean(), nullable=False, server_default=sa.false()))
            batch_op.create_index(batch_op.f(f'ix_{tbl}_is_demo'), ['is_demo'], unique=False)


def downgrade() -> None:
    for tbl in reversed(TABLES):
        with op.batch_alter_table(tbl, schema=None) as batch_op:
            batch_op.drop_index(batch_op.f(f'ix_{tbl}_is_demo'))
            batch_op.drop_column('is_demo')
