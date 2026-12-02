1: import hmac
2: 
3: from flask import Blueprint, request, abort, session, redirect, url_for, current_app
4: from google.oauth2 import id_token
5: from google.auth.transport import requests as google_requests
6: 
7: from .database import db
8: from .db_models import User, profile_picture_url
9: 
10: auth_bp = Blueprint("auth", __name__, url_prefix="/auth")
11: 
12: 
13: def sign_in_user(user):
14:     session.pop("pending_user", None)
15:     session["id"] = user.id
16:     session["username"] = user.username
17:     session["email"] = user.email
18: 
19: 
20: @auth_bp.post("/google")
21: def google_login():
22:     csrf_cookie = request.cookies.get("g_csrf_token")
23:     csrf_body = request.form.get("g_csrf_token")
24: 
25:     if not csrf_cookie or not csrf_body:
26:         abort(400)
27: 
28:     if not hmac.compare_digest(csrf_cookie, csrf_body):
29:         abort(400)
30: 
31:     token = request.form.get("credential")
32:     if not token:
33:         abort(400)
34: 
35:     try:
36:         user = id_token.verify_oauth2_token(
37:             token,
38:             google_requests.Request(),
39:             current_app.config["GOOGLE_CLIENT_ID"]
40:         )
41:     except ValueError:
42:         abort(401)
43: 
44:     session.clear()
45: 
46:     db_user = db.session.execute(
47:         db.select(User).filter_by(google_sub=user["sub"])
48:     ).scalar_one_or_none()
49:     
50:     if db_user is None:
51:         session["pending_user"] = {
52:             "google_sub": user["sub"],
53:             "email": user.get("email"),
54:             "name": user.get("name"),
55:             "picture_url": profile_picture_url(user.get("picture")),
56:         }
57:         return redirect(url_for("users.setup_profile"))
58: 
59:     picture_url = profile_picture_url(user.get("picture"))
60:     if db_user.picture_url != picture_url:
61:         db_user.picture_url = picture_url
62:         db.session.commit()
63:     sign_in_user(db_user)
64:     return redirect(url_for("home"))
65: 
66: 
67: @auth_bp.post("/logout")
68: def logout():
69:     session.clear()
70:     return redirect(url_for("home"))
