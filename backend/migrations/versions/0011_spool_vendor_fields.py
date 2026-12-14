"""add vendor_name, vendor_phone, vendor_url to filament_spool

Revision ID: 0011_spool_vendor_fields
Revises: 0010_log_plan_link
Create Date: 2026-12-14 10:40:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0011_spool_vendor_fields'
down_revision = '0010_log_plan_link'
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    cols = {c['name'] for c in sa.inspect(conn).get_columns('filament_spool')}
    for col_name in ('vendor_name', 'vendor_phone', 'vendor_url'):
        if col_name not in cols:
            op.add_column('filament_spool', sa.Column(col_name, sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column('filament_spool', 'vendor_url')
    op.drop_column('filament_spool', 'vendor_phone')
    op.drop_column('filament_spool', 'vendor_name')
