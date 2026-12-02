from functools import wraps
from flask import g, abort
from .database import db
from .db_models import User

def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.user is None:
            abort(401)
        return view(*args, **kwargs)
    return wrapped

def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.user is None:
            abort(401)
        if not g.user.is_admin:
            abort(403)
        return view(*args, **kwargs)
    return wrapped
