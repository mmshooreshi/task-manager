"""add Bambu Cloud sync and telemetry columns to print_log

Revision ID: 0005_print_log_cloud
Revises: 0004_printer_cloud
Create Date: 2026-12-13 05:11:00.000000
"""
from alembic import op
import sqlalchemy as sa
import sqlmodel


revision = '0005_print_log_cloud'
down_revision = '0004_printer_cloud'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('print_log', schema=None) as batch_op:
        batch_op.add_column(sa.Column('source', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='manual'))
        batch_op.add_column(sa.Column('external_job_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
        batch_op.add_column(sa.Column('cover_url', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
        batch_op.add_column(sa.Column('started_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True))
        batch_op.add_column(sa.Column('ended_at', sqlmodel.sql.sqltypes.UTCDateTime(), nullable=True))
        batch_op.add_column(sa.Column('raw_cloud_json', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='{}'))
        batch_op.create_index(batch_op.f('ix_print_log_source'), ['source'], unique=False)
        batch_op.create_index(batch_op.f('ix_print_log_external_job_id'), ['external_job_id'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('print_log', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_print_log_external_job_id'))
        batch_op.drop_index(batch_op.f('ix_print_log_source'))
        batch_op.drop_column('raw_cloud_json')
        batch_op.drop_column('ended_at')
        batch_op.drop_column('started_at')
        batch_op.drop_column('cover_url')
        batch_op.drop_column('external_job_id')
        batch_op.drop_column('source')
