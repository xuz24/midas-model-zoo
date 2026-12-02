import hmac

from flask import Blueprint, request, abort, session, redirect, url_for, current_app
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests

from functools import wraps

from flask import g

from .database import db, csrf
from .db_models import User, profile_picture_url

auth_bp = Blueprint("auth", __name__, url_prefix="/auth")

@auth_bp.before_app_request
def load_current_user():
    user_id = session.get("user_id")
    g.user = db.session.get(User, user_id) if type(user_id) is int else None
    if user_id is not None and g.user is None:
        session.clear()


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.user is None:
            abort(401)
        return view(*args, **kwargs)
    return wrapped


def admin_required(view):
    @wraps(view)
    @login_required
    def wrapped(*args, **kwargs):
        if not g.user.is_admin:
            abort(403)
        return view(*args, **kwargs)
    return wrapped


def sign_in_user(user):
    session.clear()
    session["user_id"] = user.id
    session["email"] = user.email

@auth_bp.post("/google")
@csrf.exempt
def google_login():
    csrf_cookie = request.cookies.get("g_csrf_token")
    csrf_body = request.form.get("g_csrf_token")

    if not csrf_cookie or not csrf_body:
        abort(400)

    if not hmac.compare_digest(csrf_cookie, csrf_body):
        abort(400)

    token = request.form.get("credential")
    if not token:
        abort(400)

    try:
        user = id_token.verify_oauth2_token(
            token,
            google_requests.Request(),
            current_app.config["GOOGLE_CLIENT_ID"]
        )
    except ValueError:
        abort(401)

    session.clear()

    db_user = db.session.execute(
        db.select(User).filter_by(google_sub=user["sub"])
    ).scalar_one_or_none()
    
    if db_user is None:
        session["pending_user"] = {
            "google_sub": user["sub"],
            "email": user.get("email"),
            "name": user.get("name"),
            "picture_url": profile_picture_url(user.get("picture")),
        }
        return redirect(url_for("users.setup_profile"))

    picture_url = profile_picture_url(user.get("picture"))
    if db_user.picture_url != picture_url:
        db_user.picture_url = picture_url
        db.session.commit()
    sign_in_user(db_user)
    return redirect(url_for("home"))

@auth_bp.post("/logout")
def logout():
    session.clear()
    return redirect(url_for("home"))
