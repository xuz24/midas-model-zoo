"""Manage administrative access independently of academic profile roles."""
import click
from flask.cli import with_appcontext

from .database import db
from .db_models import User


def set_admin(username, enabled):
    user = db.session.scalar(db.select(User).where(User.username == username.lower()))
    if user is None:
        raise click.ClickException(f'No researcher has username {username!r}.')
    user.is_admin = enabled
    db.session.commit()
    click.echo(f'Admin access {"granted to" if enabled else "revoked from"} @{user.username} (ID {user.id}).')


@click.command('grant-admin')
@click.argument('username')
@with_appcontext
def grant_admin(username):
    """Grant admin access to an existing registered USERNAME."""
    set_admin(username, True)


@click.command('revoke-admin')
@click.argument('username')
@with_appcontext
def revoke_admin(username):
    """Revoke admin access from an existing registered USERNAME."""
    set_admin(username, False)

