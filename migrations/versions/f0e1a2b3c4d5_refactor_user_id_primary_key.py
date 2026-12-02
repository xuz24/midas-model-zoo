"""Refactor users table to use an integer ID as primary key.

Revision ID: f0e1a2b3c4d5
Revises: f93b5d27c016
"""
from alembic import op
import sqlalchemy as sa

revision = 'f0e1a2b3c4d5'
down_revision = 'f93b5d27c016'
branch_labels = None
depends_on = None

NAMING = {"pk": "pk_%(table_name)s"}


def upgrade():
    connection = op.get_bind()
    op.add_column('users', sa.Column('id', sa.Integer(), nullable=True))
    usernames = connection.execute(
        sa.text('SELECT username FROM users ORDER BY username')).scalars().all()
    for identifier, username in enumerate(usernames, start=1):
        connection.execute(
            sa.text('UPDATE users SET id = :id WHERE username = :username'),
            {'id': identifier, 'username': username})

    pk_name = sa.inspect(connection).get_pk_constraint('users')['name'] or 'pk_users'
    with op.batch_alter_table('users', naming_convention=NAMING, recreate='always') as batch:
        batch.drop_constraint(pk_name, type_='primary')
        batch.alter_column('id', existing_type=sa.Integer(), nullable=False)
        batch.create_primary_key('pk_users', ['id'])
        batch.create_unique_constraint('uq_users_username', ['username'])


def downgrade():
    with op.batch_alter_table('users', naming_convention=NAMING, recreate='always') as batch:
        batch.drop_constraint('pk_users', type_='primary')
        batch.drop_constraint('uq_users_username', type_='unique')
        batch.drop_column('id')
        batch.create_primary_key('pk_users', ['username'])
