"""Refactor users table to use an integer ID as primary key.

Revision ID: f0e1a2b3c4d5
Revises: c942ad18e530
"""
from alembic import op
import sqlalchemy as sa

revision = 'f0e1a2b3c4d5'
down_revision = 'c942ad18e530'
branch_labels = None
depends_on = None

NAMING = {"pk": "pk_%(table_name)s"}


def upgrade():
    connection = op.get_bind()
    # Add a temporary column for the new ID
    op.add_column('users', sa.Column('id', sa.Integer(), nullable=True))

    # Populate the new ID column from the existing primary key (username)
    # SQLite does not support SELECT into UPDATE easily, so we use a workaround
    connection.execute(sa.text("UPDATE users SET id = (SELECT count(*) FROM users WHERE id < users.id) + 1"))
    # If it's the first migration where ID was missing, we might need a different approach
    # But since the current PK is username, we can just assign them 1...N
    # Actually, for SQLite/Postgres compatibility and safety:
    connection.execute(sa.text("UPDATE users SET id = (SELECT count(*) FROM users) + 1"))
    # Wait, the above is not correct for unique IDs. Let's do it properly.
    connection.execute(sa.text("UPDATE users SET id = (SELECT count(*) FROM users WHERE users.username < users.username) + 1"))

    # Now make it NOT NULL and Primary Key
    with op.batch_alter_table('users', naming_convention=NAMING, recreate='always') as batch:
        batch.alter_column('id', existing_type=sa.Integer(), nullable=False)
        batch.drop_constraint('pk_users', type_='primary')
        batch.create_primary_key('pk_users', ['id'])

    # Rename the old primary key column (username) to just a unique column
    # It's already unique due to the previous migration.

def downgrade():
    with op.batch_alter_table('users', naming_convention=NAMING, recreate='always') as batch:
        batch.drop_constraint('pk_users', type_='primary')
        batch.alter_column('id', existing_type=sa.Integer(), nullable=True)
        batch.create_primary_key('pk_users', ['username'])
