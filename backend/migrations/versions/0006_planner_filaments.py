"""add filament_spool and print_plan_item tables

Revision ID: 0006_planner_filaments
Revises: 0005_print_log_cloud
Create Date: 2026-12-13 06:30:00.000000
"""
from alembic import op
import sqlalchemy as sa
import sqlmodel


revision = '0006_planner_filaments'
down_revision = '0005_print_log_cloud'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'filament_spool',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('name', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('brand', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default=''),
        sa.Column('material', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='PLA'),
        sa.Column('color_name', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default=''),
        sa.Column('color_hex', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='#94a3b8'),
        sa.Column('initial_g', sa.Float(), nullable=False, server_default='1000'),
        sa.Column('remaining_g', sa.Float(), nullable=False, server_default='1000'),
        sa.Column('price', sa.Float(), nullable=True),
        sa.Column('currency', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='USD'),
        sa.Column('purchased_on', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('filament_code', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('printer_id', sa.Integer(), nullable=True),
        sa.Column('ams_unit', sa.Integer(), nullable=True),
        sa.Column('ams_slot', sa.Integer(), nullable=True),
        sa.Column('notes', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('is_archived', sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column('created_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.Column('updated_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('filament_spool', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_filament_spool_name'), ['name'], unique=False)
        batch_op.create_index(batch_op.f('ix_filament_spool_material'), ['material'], unique=False)
        batch_op.create_index(batch_op.f('ix_filament_spool_printer_id'), ['printer_id'], unique=False)

    op.create_table(
        'print_plan_item',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('title', sqlmodel.sql.sqltypes.AutoString(), nullable=False),
        sa.Column('group_name', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='General'),
        sa.Column('source_url', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('image_url', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('image_candidates_json', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='[]'),
        sa.Column('scheduled_date', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('scheduled_time', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('order_index', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('status', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='planned'),
        sa.Column('postponed_to', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('est_duration_min', sa.Integer(), nullable=True),
        sa.Column('est_filament_g', sa.Float(), nullable=True),
        sa.Column('material', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('color_hex', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('spool_id', sa.Integer(), nullable=True),
        sa.Column('printer_id', sa.Integer(), nullable=True),
        sa.Column('notes', sqlmodel.sql.sqltypes.AutoString(), nullable=True),
        sa.Column('created_by', sa.Integer(), nullable=True),
        sa.Column('created_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.Column('updated_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    with op.batch_alter_table('print_plan_item', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_print_plan_item_title'), ['title'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_plan_item_group_name'), ['group_name'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_plan_item_scheduled_date'), ['scheduled_date'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_plan_item_status'), ['status'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_plan_item_spool_id'), ['spool_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_plan_item_printer_id'), ['printer_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_plan_item_created_by'), ['created_by'], unique=False)


def downgrade() -> None:
    op.drop_table('print_plan_item')
    op.drop_table('filament_spool')
