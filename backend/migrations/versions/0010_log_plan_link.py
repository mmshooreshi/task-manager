"""add plan_item_id foreign link to print_log

Revision ID: 0010_log_plan_link
Revises: 0009_push_notifications
Create Date: 2026-12-14 09:42:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0010_log_plan_link'
down_revision = '0009_push_notifications'
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    cols = {c['name'] for c in sa.inspect(conn).get_columns('print_log')}
    if 'plan_item_id' not in cols:
        op.add_column('print_log', sa.Column('plan_item_id', sa.Integer(), nullable=True))
        op.create_index('ix_print_log_plan_item_id', 'print_log', ['plan_item_id'])


def downgrade() -> None:
    op.drop_index('ix_print_log_plan_item_id', table_name='print_log')
    op.drop_column('print_log', 'plan_item_id')
