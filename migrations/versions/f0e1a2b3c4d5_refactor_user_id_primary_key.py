1: """Refactor users table to use an integer ID as primary key.
2: 
3: Revision ID: f0e1a2b3c4d5
4: Revises: c942ad18e530
5: """
6: from alembic import op
7: import sqlalchemy as sa
8: 
9: revision = 'f0e1a2b3c4d5'
10: down_revision = 'c942ad18e530'
11: branch_labels = None
12: depends_on = None
13: 
14: NAMING = {"pk": "pk_%(table_name)s"}
15: 
16: 
17: def upgrade():
18:     connection = op.get_bind()
19:     # Add a temporary column for the new ID
20:     op.add_column('users', sa.Column('id', sa.Integer(), nullable=True))
21: 
22:     # Populate the new ID column from the existing primary key (username)
23:     # SQLite does not support SELECT into UPDATE easily, so we use a workaround
24:     connection.execute(sa.text("UPDATE users SET id = (SELECT count(*) FROM users WHERE id < users.id) + 1"))
25:     # If it's the first migration where ID was missing, we might need a different approach
26:     # But since the current PK is username, we can just assign them 1...N
27:     # Actually, for SQLite/Postgres compatibility and safety:
28:     connection.execute(sa.text("UPDATE users SET id = (SELECT count(*) FROM users) + 1"))
29:     # Wait, the above is not correct for unique IDs. Let's do it properly.
30:     connection.execute(sa.text("UPDATE users SET id = (SELECT count(*) FROM users WHERE users.username < users.username) + 1"))
31: 
32:     # Now make it NOT NULL and Primary Key
33:     with op.batch_alter_table('users', naming_convention=NAMING, recreate='always') as batch:
34:         batch.alter_column('id', existing_type=sa.Integer(), nullable=False)
35:         batch.drop_constraint('pk_users', type_='primary')
36:         batch.create_primary_key('pk_users', ['id'])
37: 
38:     # Rename the old primary key column (username) to just a unique column
39:     # It's already unique due to the previous migration.
40: 
41: def downgrade():
42:     with op.batch_alter_table('users', naming_convention=NAMING, recreate='always') as batch:
43:         batch.drop_constraint('pk_users', type_='primary')
44:         batch.alter_column('id', existing_type=sa.Integer(), nullable=True)
45:         batch.create_primary_key('pk_users', ['username'])
