"""add push_subscription table for Web Push notifications

Revision ID: 0009_push_notifications
Revises: 0008_default_demo_mode
Create Date: 2026-12-13 11:05:00.000000
"""
from alembic import op
import sqlalchemy as sa


revision = '0009_push_notifications'
down_revision = '0008_default_demo_mode'
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    tables = set(sa.inspect(conn).get_table_names())
    if 'push_subscription' not in tables:
        op.create_table(
            'push_subscription',
            sa.Column('id', sa.Integer(), primary_key=True, nullable=False),
            sa.Column('user_id', sa.Integer(), nullable=False),
            sa.Column('endpoint', sa.String(), nullable=False),
            sa.Column('p256dh', sa.String(), nullable=False),
            sa.Column('auth', sa.String(), nullable=False),
            sa.Column('user_agent', sa.String(), nullable=True),
            sa.Column('notify_print_events', sa.Boolean(), nullable=False, server_default=sa.text('true')),
            sa.Column('notify_every_layer', sa.Boolean(), nullable=False, server_default=sa.text('false')),
            sa.Column('notify_tasks', sa.Boolean(), nullable=False, server_default=sa.text('true')),
            sa.Column('created_at', sa.DateTime(), nullable=False),
            sa.Column('updated_at', sa.DateTime(), nullable=False),
        )
        op.create_index('ix_push_subscription_user_id', 'push_subscription', ['user_id'])
        op.create_index('ix_push_subscription_endpoint', 'push_subscription', ['endpoint'], unique=True)


def downgrade() -> None:
    op.drop_index('ix_push_subscription_endpoint', table_name='push_subscription')
    op.drop_index('ix_push_subscription_user_id', table_name='push_subscription')
    op.drop_table('push_subscription')
