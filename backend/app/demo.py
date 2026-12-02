"""Prepare the local demo from versioned fixtures, preserving existing accounts."""
from datetime import datetime
import os
from pathlib import Path
from random import Random

import click
from flask.cli import with_appcontext
from flask_migrate import upgrade
import yaml

from .database import db
from .db_models import User
from .profile_links import PROFILE_LINK_FIELDS
from .profile_options import RESEARCH_INTERESTS
from .records import KINDS, RECORDS_ROOT

ROOT = Path(__file__).resolve().parents[2]
DEMO_USERS = ROOT / "demo" / "researchers.yaml"


def seed_researchers(session, refresh_links=False):
    entries = yaml.safe_load(DEMO_USERS.read_text(encoding="utf-8"))
    added = 0
    for entry in entries:
        # Fixture identities can never match a Google account's numeric subject.
        subject = f"demo:{entry['username']}"
        existing = session.scalar(db.select(User).filter_by(username=entry['username']))
        if existing is not None:
            if refresh_links and existing.google_sub == subject:
                for field in [name for name, _, _ in PROFILE_LINK_FIELDS] + ['additional_links']:
                    setattr(existing, field, entry.get(field))
                existing.other_url = ''
            continue
        if session.scalar(db.select(User).filter_by(google_sub=subject)) is not None:
            continue
        fields = dict(entry)
        fields['created_at'] = datetime.fromisoformat(str(fields['created_at']))
        session.add(User(google_sub=subject, **fields))
        added += 1
    session.commit()
    return added


def seed_graph_demo(session, records_root=RECORDS_ROOT):
    """Create a repeatable, minimal network of 180 people and 360 records."""
    rng = Random(2026)
    teams = []
    added_users = added_records = 0
    for team in range(12):
        members = []
        for member in range(15):
            number = team * 15 + member + 1
            username = f'demo_network_{number:03}'
            subject = f'demo:{username}'
            user = session.scalar(db.select(User).filter_by(username=username))
            if user is None:
                # Preserve renamed demo accounts and any existing real accounts.
                if session.scalar(db.select(User).filter_by(google_sub=subject)) is not None:
                    continue
                user = User(username=username, google_sub=subject, name=f'Demo Researcher {number:03}',
                            institution='University of Michigan',
                            role=('Professor', 'Student', 'Research Scientist')[member % 3],
                            research_interests=', '.join([RESEARCH_INTERESTS[team], RESEARCH_INTERESTS[(team + 4) % len(RESEARCH_INTERESTS)]]),
                            created_at=datetime(2026, 11, team + 1))
                session.add(user)
                added_users += 1
            if user.google_sub == subject and member < 14:
                members.append(username)
        # The final person in each team stays isolated to exercise that case.
        teams.append(members)
    session.commit()

    for number in range(360):
        kind = KINDS[number % len(KINDS)]
        record_id = f'demo-network-{number + 1:03}'
        path = records_root / kind / f'{record_id}.yaml'
        if path.exists():
            continue
        team = number // 24 if number < 288 else number % 12
        members = teams[team]
        if len(members) < 2:
            continue
        if number < 288:
            index = number % 24
            authors = [members[index % len(members)], members[(index + 1) % len(members)]]
            remaining = [name for name in members if name not in authors]
            authors += rng.sample(remaining, min(len(remaining), rng.randint(0, 3)))
        else:
            authors = [rng.choice(teams[index]) for index in rng.sample(range(12), 3) if teams[index]]
        record = dict(id=record_id, summary='Synthetic graph demo record.',
                      authors=['@' + name for name in authors], tags=['demo', 'network'],
                      last_updated='2026-11-15')
        record['title' if kind == 'papers' else 'name'] = f'Network demo {number + 1:03}'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(yaml.safe_dump(record, sort_keys=False), encoding='utf-8')
        added_records += 1
    return added_users, added_records


@click.command("prepare-demo")
@click.option('--refresh-links', is_flag=True, help='Refresh links on existing fictional demo accounts.')
@click.option('--large-graph', is_flag=True, help='Add 180 minimal researchers and 360 shared records for graph exploration.')
@with_appcontext
def prepare_demo(refresh_links=False, large_graph=False):
    """Apply migrations and seed fictional researchers for the local demo."""
    if os.environ.get("DEMO_DATA", "1").lower() in {"0", "false", "no"}:
        click.echo("Demo data disabled (DEMO_DATA=0).")
        return
    upgrade(directory=str(ROOT / "migrations"))
    added = seed_researchers(db.session, refresh_links=refresh_links)
    click.echo(f"Demo ready: added {added} fictional researcher profiles.")
    if refresh_links:
        click.echo('Refreshed placeholder links on fictional demo accounts.')
    if large_graph:
        users, records = seed_graph_demo(db.session)
        click.echo(f'Graph demo ready: added {users} researchers and {records} shared records.')
