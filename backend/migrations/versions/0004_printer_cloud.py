"""add Bambu Cloud MQTT columns to printer

Revision ID: 0004_printer_cloud
Revises: 0003_hub_library
Create Date: 2026-12-13 04:36:00.000000
"""
from alembic import op
import sqlalchemy as sa
import sqlmodel


revision = '0004_printer_cloud'
down_revision = '0003_hub_library'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('printer', schema=None) as batch_op:
        batch_op.add_column(sa.Column('connection_mode', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='lan'))
        batch_op.add_column(sa.Column('cloud_region', sqlmodel.sql.sqltypes.AutoString(), nullable=False, server_default='global'))
        batch_op.add_column(sa.Column('cloud_user_id', sqlmodel.sql.sqltypes.AutoString(), nullable=True))
        batch_op.add_column(sa.Column('cloud_token', sqlmodel.sql.sqltypes.AutoString(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table('printer', schema=None) as batch_op:
        batch_op.drop_column('cloud_token')
        batch_op.drop_column('cloud_user_id')
        batch_op.drop_column('cloud_region')
        batch_op.drop_column('connection_mode')
