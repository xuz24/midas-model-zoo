"""Add an administrative permission independent of academic role.

Revision ID: a14b62c8d901
Revises: f0e1a2b3c4d5
"""
from alembic import op
import sqlalchemy as sa

revision = 'a14b62c8d901'
down_revision = 'f0e1a2b3c4d5'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('is_admin', sa.Boolean(), nullable=False,
                                   server_default=sa.false()))


def downgrade():
    with op.batch_alter_table('users') as batch:
        batch.drop_column('is_admin')
