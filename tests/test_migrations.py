from pathlib import Path
import tempfile
import unittest

from alembic.script import ScriptDirectory
from flask import Flask
from flask_migrate import Migrate, downgrade, upgrade
from flask_sqlalchemy import SQLAlchemy
import sqlalchemy as sa


MIGRATIONS = str(Path(__file__).resolve().parents[1] / 'migrations')
PREVIOUS = 'f93b5d27c016'
HEAD = 'f0e1a2b3c4d5'


class MigrationTests(unittest.TestCase):
    def test_single_head(self):
        self.assertEqual(ScriptDirectory(MIGRATIONS).get_heads(), [HEAD])

    def test_integer_ids_preserve_profiles_and_round_trip(self):
        with tempfile.TemporaryDirectory() as folder:
            app = Flask(__name__)
            app.config['SQLALCHEMY_DATABASE_URI'] = f'sqlite:///{folder}/migration.db'
            db = SQLAlchemy(app)
            Migrate(app, db, directory=MIGRATIONS)
            with app.app_context():
                try:
                    upgrade(revision=PREVIOUS)
                    with db.engine.begin() as connection:
                        connection.execute(sa.text(
                            'INSERT INTO users (username, google_sub, bio, additional_links) '
                            'VALUES (:username, :subject, :bio, :links)'), [
                                dict(username=name, subject=f'google:{name}',
                                     bio=f'Bio for {name}', links='[]')
                                for name in ('zoe', 'alice', 'maya')])
                    upgrade()
                    with db.engine.begin() as connection:
                        rows = connection.execute(sa.text(
                            'SELECT id, username, bio, additional_links FROM users ORDER BY id')).all()
                        self.assertEqual(rows, [
                            (i, name, f'Bio for {name}', '[]')
                            for i, name in enumerate(('alice', 'maya', 'zoe'), 1)])
                        connection.execute(sa.text(
                            "INSERT INTO users (username, google_sub) VALUES ('new', 'google:new')"))
                        self.assertEqual(connection.scalar(sa.text(
                            "SELECT id FROM users WHERE username = 'new'")), 4)
                    with self.assertRaises(sa.exc.IntegrityError):
                        with db.engine.begin() as connection:
                            connection.execute(sa.text(
                                "INSERT INTO users (username, google_sub) VALUES ('alice', 'duplicate')"))
                    downgrade(revision=PREVIOUS)
                    self.assertNotIn('id', [col['name'] for col in sa.inspect(db.engine).get_columns('users')])
                    self.assertEqual(sa.inspect(db.engine).get_pk_constraint('users')['constrained_columns'], ['username'])
                    upgrade()
                    with db.engine.connect() as connection:
                        self.assertEqual(connection.scalar(sa.text('SELECT count(*) FROM users')), 4)
                finally:
                    db.session.remove()
                    db.engine.dispose()
