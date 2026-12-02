from pathlib import Path
import json
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

import yaml
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.app import app
from backend.app.db_models import User
from backend.app.records import KINDS, load_records, researcher_records, researcher_profile_data, _researcher_index


class ResearchCreditTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        for kind in KINDS:
            (self.root / kind).mkdir()
        records = patch('backend.app.records.RECORDS_ROOT', self.root)
        records.start()
        self.addCleanup(records.stop)
        engine = create_engine('sqlite:///:memory:')
        User.__table__.create(engine)
        self.database = Session(engine)
        self.addCleanup(engine.dispose)
        self.addCleanup(self.database.close)
        database = patch('backend.app.users.db', SimpleNamespace(select=select, session=self.database))
        database.start()
        self.addCleanup(database.stop)
        auth_database = patch('backend.app.auth.db', SimpleNamespace(select=select, session=self.database))
        auth_database.start()
        self.addCleanup(auth_database.stop)
        self.client = app.test_client()

    def write_record(self, kind, record_id, authors, updated='2026-11-15'):
        record = dict(id=record_id, summary='Research summary.', authors=authors,
                      last_updated=updated)
        record['title' if kind == 'papers' else 'name'] = record_id
        (self.root / kind / f'{record_id}.yaml').write_text(yaml.safe_dump(record))

    def test_graph_includes_all_accounts_and_filters_only_change_matches(self):
        self.database.add_all([
            User(username='alice', google_sub='private-sub', email='private@example.org',
                 name='Alice', institution='Michigan', role='Professor', research_interests='Climate'),
            User(username='bob', google_sub='bob', name='Bob'),
            *[User(username=f'person{i}', google_sub=f'person{i}') for i in range(25)],
        ])
        self.database.commit()
        for kind in KINDS:
            self.write_record(kind, 'shared', ['@alice', '@ALICE', '@bob', '@missing', 'person0'])
        def graph(**filters):
            response = self.client.get('/users', query_string=dict(view='graph', **filters))
            self.assertEqual(response.status_code, 200)
            html = response.get_data(as_text=True)
            self.assertIn('role="switch" aria-checked="true"', html)
            self.assertNotIn('private@example.org', html)
            self.assertNotIn('private-sub', html)
            data = html.split('<script id="researcher-graph-data" type="application/json">')[1].split('</script>')[0]
            return json.loads(data), html
        initial, _ = graph(page=2)
        self.assertEqual(len(initial['nodes']), 27)
        self.assertTrue(all(node['matched'] for node in initial['nodes']))
        ids = {node['username']: node['id'] for node in initial['nodes']}
        self.assertEqual(initial['edges'], [dict(source=ids['alice'], target=ids['bob'], count=4)])
        self.assertTrue(all(identifier.isdigit() for identifier in ids.values()))
        filtered, html = graph(q='alice', tag='Climate', institution='Michigan', role='Professor')
        self.assertEqual(len(filtered['nodes']), 27)
        self.assertEqual([n['id'] for n in filtered['nodes'] if n['matched']], [ids['alice']])
        self.assertEqual(filtered['edges'], initial['edges'])
        self.assertIn('name="view" value="graph"', html)
        self.assertIn('view=graph', html)
        unmatched, _ = graph(q='no match')
        self.assertFalse(any(node['matched'] for node in unmatched['nodes']))
        self.assertEqual(unmatched['edges'], initial['edges'])
        self.write_record('papers', 'shared', ['@alice'])
        self.assertEqual(graph()[0]['edges'][0]['count'], 3)
        redirect = self.client.get('/users/graph?tag=Climate')
        self.assertEqual(redirect.status_code, 302)
        self.assertIn('view=graph', redirect.location)
        self.assertIn('tag=Climate', redirect.location)

    def test_graph_empty_directory(self):
        html = self.client.get('/users?view=graph').get_data(as_text=True)
        self.assertIn('"edges": [], "nodes": []', html)

    def test_profiles_show_explicit_credits_across_all_catalogs(self):
        for kind in KINDS:
            self.write_record(kind, f'{kind}-credited', ['Named Author', '@ALICE', '@alice', '@bob'])
            self.write_record(kind, f'{kind}-unrelated', ['Alice', 'alice', '@alice_other'])
        alice = User(username='alice', google_sub='alice-sub', email='private@example.org')
        self.database.add(alice)
        self.database.commit()
        with patch('backend.app.users.db.session.get', return_value=alice):
            response = self.client.get('/user/alice')
        self.assertEqual(response.status_code, 200)
        html = response.get_data(as_text=True)
        for kind in KINDS:
            self.assertEqual(html.count(f'href="/{kind}/{kind}-credited"'), 1)
            self.assertNotIn(f'{kind}-unrelated', html)
        self.assertNotIn('private@example.org', html)
        self.assertEqual(len(researcher_records('bob')), 4)
        self.assertEqual(researcher_records('ali'), [])

    def test_record_links_and_live_profile_updates(self):
        self.write_record('models', 'example', ['Named Author', '@ALICE'])
        response = self.client.get('/models/example')
        self.assertEqual(response.status_code, 200)
        html = response.get_data(as_text=True)
        self.assertIn('href="/user/alice">@alice</a>', html)
        self.assertIn('Named Author', html)
        self.write_record('models', 'older', ['@alice'], '2026-11-01')
        self.assertEqual([r['title'] for r in researcher_records('alice')[0]['records']], ['example', 'older'])
        self.write_record('models', 'example', ['@bob'])
        self.assertEqual([r['title'] for r in researcher_records('alice')[0]['records']], ['older'])

    def test_invalid_username_credits_are_rejected(self):
        for authors in ('@alice', ['@../../alice'], ['@ab'], ['@alice@example.org'], ['@<script>']):
            with self.subTest(authors=authors):
                self.write_record('models', 'example', authors)
                with self.assertRaisesRegex(ValueError, 'example.yaml'):
                    load_records('models')

    def test_collaborators_rank_shared_entries_and_link_public_profiles(self):
        self.database.add_all([
            User(username='alice', google_sub='alice-sub', name='Alice'),
            User(username='bob', google_sub='bob-sub', name='Zoe Frequent', email='private-bob@example.org'),
            User(username='carol', google_sub='carol-sub', name='Amy Occasional'),
            User(username='david', google_sub='david-sub', name='Ben Occasional'),
            User(username='unrelated', google_sub='unrelated-sub', name='Unrelated Person'),
        ])
        self.database.commit()
        # The same ID in separate catalogs is still a separate shared entry.
        for kind in KINDS:
            self.write_record(kind, 'shared', ['@ALICE', '@alice', '@BOB', '@bob', '@unregistered'])
        self.write_record('papers', 'occasional', ['@alice', '@carol', '@david', '@DAVID'])
        self.write_record('models', 'named-only', ['Alice', '@unrelated'])
        self.write_record('datasets', 'different-user', ['@alice_other', '@unrelated'])
        html = self.client.get('/user/alice').get_data(as_text=True)
        section = html.split('<ol class="profile-collaborators">', 1)[1].split('</ol>', 1)[0]
        self.assertLess(section.index('/user/bob'), section.index('/user/carol'))
        self.assertLess(section.index('/user/carol'), section.index('/user/david'))
        self.assertIn('4 shared entries', section)
        self.assertEqual(section.count('1 shared entry'), 2)
        self.assertEqual(section.count('href="/user/bob"'), 1)
        for excluded in ('/user/alice', '/user/unrelated', '/user/unregistered', 'private-bob@example.org', 'bob-sub'):
            self.assertNotIn(excluded, section)
        # Changing credits is reflected on the next profile request.
        self.write_record('papers', 'occasional', ['@carol', '@david'])
        updated = self.client.get('/user/alice').get_data(as_text=True)
        self.assertNotIn('href="/user/carol"', updated)
        self.assertNotIn('href="/user/david"', updated)

    def test_collaborators_empty_state_for_solo_and_unregistered_credits(self):
        self.database.add(User(username='alice', google_sub='alice-sub'))
        self.database.commit()
        for authors in ([], ['@alice'], ['@alice', '@unregistered', 'Named Author']):
            with self.subTest(authors=authors):
                self.write_record('models', 'solo', authors)
                html = self.client.get('/user/alice').get_data(as_text=True)
                self.assertIn('No collaborators yet.', html)
                self.assertNotIn('<ol class="profile-collaborators">', html)

    def test_profile_index_reused_across_visits_and_researchers(self):
        self.write_record('models', 'shared', ['@alice', '@bob'])
        self.database.add_all([User(username=name, google_sub=name) for name in ('alice', 'bob')])
        self.database.commit()
        _researcher_index.cache_clear()
        with patch('backend.app.records.load_records', wraps=load_records) as load:
            for username in ('alice', 'bob', 'alice'):
                self.assertEqual(self.client.get('/user/' + username).status_code, 200)
            self.assertEqual(load.call_count, len(KINDS))
            self.assertEqual(_researcher_index.cache_info().misses, 1)
            self.assertEqual(_researcher_index.cache_info().hits, 2)

    def test_profile_index_refreshes_for_added_edited_and_deleted_files(self):
        self.write_record('models', 'shared', ['@alice', '@bob'])
        self.assertEqual(researcher_profile_data('alice')[1], {'bob': 1})
        self.write_record('papers', 'shared', ['@alice', '@bob'])
        self.assertEqual(researcher_profile_data('alice')[1], {'bob': 2})
        self.write_record('models', 'shared', ['@alice', '@carol'])
        self.assertEqual(researcher_profile_data('alice')[1], {'bob': 1, 'carol': 1})
        (self.root / 'papers' / 'shared.yaml').unlink()
        self.assertEqual(researcher_profile_data('alice')[1], {'carol': 1})
        (self.root / 'models' / 'shared.yaml').unlink()
        self.assertEqual(researcher_profile_data('alice'), ([], {}))

    def test_profile_cache_does_not_retain_request_mutations_or_account_data(self):
        self.write_record('models', 'shared', ['@alice', '@bob'])
        groups, counts = researcher_profile_data('alice')
        groups.clear()
        counts.clear()
        self.assertEqual(len(researcher_profile_data('alice')[0]), 1)
        self.assertEqual(researcher_profile_data('alice')[1], {'bob': 1})
        self.database.add(User(username='alice', google_sub='alice'))
        self.database.commit()
        self.assertIn('No collaborators yet.', self.client.get('/user/alice').get_data(as_text=True))
        bob = User(username='bob', google_sub='bob', name='New Collaborator')
        self.database.add(bob)
        self.database.commit()
        self.assertIn('New Collaborator', self.client.get('/user/alice').get_data(as_text=True))
        bob.name = 'Updated Collaborator'
        self.database.commit()
        self.assertIn('Updated Collaborator', self.client.get('/user/alice').get_data(as_text=True))

    def test_invalid_edits_raise_and_recover_without_serving_stale_cache(self):
        self.write_record('models', 'shared', ['@alice', '@bob'])
        researcher_profile_data('alice')
        self.write_record('models', 'shared', ['@invalid!'])
        with self.assertRaisesRegex(ValueError, 'shared.yaml'):
            researcher_profile_data('alice')
        self.write_record('models', 'shared', ['@alice', '@carol'])
        self.assertEqual(researcher_profile_data('alice')[1], {'carol': 1})

    def test_empty_profile_explains_username_credits_to_owner(self):
        alice = User(username='alice', google_sub='alice-sub')
        self.database.add(alice)
        self.database.commit()
        with self.client.session_transaction() as session:
            session['user_id'] = alice.id
        with patch('backend.app.users.db.session.get', return_value=alice):
            html = self.client.get('/user/alice').get_data(as_text=True)
        self.assertIn('Research that credits @alice will appear here.', html)
