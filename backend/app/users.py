1: import re
2: from math import ceil
3: from itertools import zip_longest
4: from sqlalchemy import func, or_
5: 
6: from flask import Blueprint, request, abort, session, redirect, url_for, render_template, flash
7: from sqlalchemy.exc import IntegrityError
8: 
9: from .auth import sign_in_user
10: from .database import db
11: from .db_models import User
12: from .profile_options import UNIVERSITY_AFFILIATIONS, RESEARCH_INTERESTS
13: from .profile_links import PROFILE_LINK_FIELDS, normalize_profile_link
14: from .records import researcher_profile_data, researcher_edges
15: 
16: users_bp = Blueprint("users", __name__)
17: 
18: def current_user():
19:     user = db.session.get(User, session["id"])
20:     if user is None:
21:         session.clear()
22:         abort(401)
23:     return user
24: 
25: 
26: @users_bp.get("/users")
27: def directory():
28:     graph_view = request.args.get('view') == 'graph'
29:     query = request.args.get("q", "").strip()[:200]
30:     sort = 'joined' if request.args.get('sort') == 'joined' else 'name'
31:     selected = {key: list(dict.fromkeys(value.strip()[:255] for value in request.args.getlist(key) if value.strip()))
32:                 for key in ('tag', 'institution', 'role')}
33:     # Only public metadata is needed to build facets and match whole interest tags.
34:     metadata = db.session.execute(db.select(User.username, User.institution, User.role, User.research_interests)).all()
35:     facets = {key: {} for key in selected}
36:     tagged_users = []
37:     for username, institution, role, interests in metadata:
38:         tags = {tag.strip() for tag in (interests or '').split(',') if tag.strip()}
39:         if {value.casefold() for value in selected['tag']} & {tag.casefold() for tag in tags}:
40:             tagged_users.append(username)
41:         for key, values in (('tag', tags), ('institution', [institution]), ('role', [role])):
42:             for value in {value.strip().casefold(): value.strip() for value in values if value and value.strip()}.values():
43:                 option = facets[key].setdefault(value.casefold(), dict(value=value, count=0))
44:                 option['count'] += 1
45:     for key, values in selected.items():
46:         for value in values:
47:             facets[key].setdefault(value.casefold(), dict(value=value, count=0))
48: 
49:     def directory_url(**changes):
50:         params = dict(q=query, **selected, sort=sort if sort != 'name' else '',
51:                       view='graph' if graph_view else '')
52:         params.update(changes)
53:         return url_for('users.directory', **{key: value for key, value in params.items() if value})
54: 
55:     page = max(1, request.args.get("page", 1, type=int))
56:     statement = db.select(User)
57:     if selected['tag']:
58:         statement = statement.where(User.username.in_(tagged_users))
59:     for key, column in (('institution', User.institution), ('role', User.role)):
60:         if selected[key]:
61:             statement = statement.where(func.lower(func.trim(column)).in_([value.lower() for value in selected[key]]))
62:     if query:
63:         statement = statement.where(or_(*[
64:             column.icontains(query, autoescape=True) for column in
65:             (User.name, User.username, User.institution, User.role, User.research_interests, User.bio)
66:         ]))
67:     total = db.session.scalar(db.select(func.count()).select_from(statement.subquery()))
68:     per_page = 24
69:     pages = max(1, ceil(total / per_page))
70:     page = min(page, pages)
71:     ordering = [func.lower(func.coalesce(User.name, User.username)), User.username]
72:     if sort == 'joined':
73:         ordering.insert(0, User.created_at.desc())
74:     all_users = db.session.execute(db.select(User).order_by(User.username)).scalars().all()
75:     directory_data = dict(researchers=[dict(username=user.username, name=user.name or user.username,
76:                                           institution=user.institution or '', role=user.role or '',
77:                                           bio=user.bio or '', tags=user.interest_list, avatar_url=user.avatar_url,
78:                                           created_at=user.created_at.isoformat() if user.created_at else '',
79:                                           url=url_for('users.user', username=user.username)) for user in all_users],
80:                           edges=researcher_edges(user.username for user in all_users))
81:     graph_data = None
82:     researchers = []
83:     if graph_view:
84:         matched = set(db.session.execute(statement.with_only_columns(User.username)).scalars())
85:         graph_data = dict(nodes=[dict(id=user.username, name=user.name or user.username,
86:                                      url=url_for('users.user', username=user.username), matched=user.username in matched)
87:                                  for user in all_users], edges=directory_data['edges'])
88:     else:
89:         researchers = db.session.execute(statement.order_by(*ordering)
90:                                         .offset((page - 1) * per_page).limit(per_page)).scalars().all()
91:     return render_template("users.html", researchers=researchers, query=query,
92:                            selected_filters=selected, filter_groups=[dict(key=key, label=label,
93:                            options=sorted(facets[key].values(), key=lambda option: option['value'].casefold()))
94:                            for key, label in (('tag', 'Tags'), ('institution', 'Institutions'), ('role', 'Roles'))],
95:                            directory_url=directory_url, directory_total=len(metadata), sort=sort,
96:                            has_filters=bool(query or any(selected.values())),
97:                            total=total, page=page, pages=pages,
98:                            graph_view=graph_view, graph_data=graph_data, directory_data=directory_data,
99:                            title="Researchers | Michigan Research Hub")
100: 
101: 
102: @users_bp.get("/users/graph")
103: def graph():
104:     return redirect(url_for('users.directory', **{**request.args.to_dict(flat=False), 'view': 'graph'}))
105: 
106: 
107: @users_bp.get("/profile")
108: def profile():
109:     if session.get("pending_user"):
110:         return redirect(url_for("users.setup_profile"))
111:     if session.get("id") is None:
112:         return redirect(url_for("home"))
113:     user = current_user()
114:     return redirect(url_for("users.user", username=user.username))
115: 
116: @users_bp.get("/user/<username>")
117: def user(username):
118:     user = db.session.get(User, username.lower())
119:     if user is None:
120:         abort(404)
121:     if username != user.username:
122:         return redirect(url_for("users.user", username=user.username), code=301)
123:     research_groups, shared_counts = researcher_profile_data(user.username)
124:     collaborators = []
125:     if shared_counts:
126:         collaborators = [dict(user=collaborator, count=shared_counts[collaborator.username])
127:                          for collaborator in db.session.execute(
128:                              db.select(User).where(User.username.in_(shared_counts))).scalars()]
129:         collaborators.sort(key=lambda item: (-item['count'],
130:                                              (item['user'].name or item['user'].username).casefold(),
131:                                              item['user'].username))
132:     return render_template("profile.html", user=user, interests=user.interest_list,
133:                            research_groups=research_groups, collaborators=collaborators,
134:                            is_owner=session.get("id") == user.id,
135:                            title=f"{user.name or 'Researcher'} | Michigan Research Hub")
136: 
137: @users_bp.route("/setup-profile", methods=["GET", "POST"])
138: def setup_profile():
139:     pending = session.get("pending_user")
140:     if session.get("id") is None and not pending:
141:         return redirect(url_for("home"))
142: 
143:     user = current_user() if session.get("id") else User(**pending)
144:     # A second tab may already have completed this Google account's setup.
145:     if pending:
146:         existing = db.session.execute(db.select(User).filter_by(
147:             google_sub=pending["google_sub"])).scalar_one_or_none()
148:         if existing:
149:             sign_in_user(existing)
150:             return redirect(url_for("users.profile"))
151:     fields = {name: getattr(user, name) or "" for name in
152:               ("username", "name", "institution", "role", "research_interests", "bio",
153:                *(field for field, _, _ in PROFILE_LINK_FIELDS))}
154:     selected_interests = user.interest_list
155:     additional_links = user.additional_link_list
156:     errors = {}
157: 
158:     if request.method == "POST":
159:         fields = {name: request.form.get(name, "").strip() for name in fields}
160:         additional_links = []
161:         for label, url in zip_longest(request.form.getlist("additional_link_label"),
162:                                       request.form.getlist("additional_link_url"), fillvalue=""):
163:             label, url = label.strip(), url.strip()
164:             if not label and not url:
165:                 continue
166:             normalized = normalize_profile_link(url, "other_url")
167:             if not normalized:
168:                 errors["additional_links"] = "Enter a valid http:// or https:// URL for each additional link, up to 2,048 characters."
169:             if len(label) > 80 or re.search(r"[\x00-\x1f\x7f]", label):
170:                 errors["additional_links"] = "Use labels up to 80 characters, without control characters."
171:             additional_links.append({"label": label, "url": normalized or url})
172:         for field, _, _ in PROFILE_LINK_FIELDS:
173:             if fields[field]:
174:                 normalized = normalize_profile_link(fields[field], field)
175:                 if normalized:
176:                     fields[field] = normalized
177:                 else:
178:                     errors[field] = "Enter a valid http:// or https:// URL, up to 2,048 characters."
179:                     if field == "orcid_url":
180:                         errors[field] += " You can also enter an ORCID iD (0000-0000-0000-000X)."
181:         submitted = request.form.getlist("research_interests")
182:         custom_interest = request.form.get("custom_interest", "").strip()
183:         if custom_interest:
184:             submitted.append(custom_interest)
185:         canonical = {interest.casefold(): interest for interest in RESEARCH_INTERESTS}
186:         selected_interests = []
187:         seen = set()
188:         for value in submitted:
189:             value = " ".join(value.split())
190:             value = canonical.get(value.casefold(), value)
191:             if value.casefold() not in seen:
192:                 selected_interests.append(value)
193:                 seen.add(value.casefold())
194:         fields["research_interests"] = ", ".join(selected_interests)
195:         if fields["institution"] and fields["institution"] not in UNIVERSITY_AFFILIATIONS:
196:             errors["institution"] = "Choose a university affiliation from the list."
197:         if len(selected_interests) > 20:
198:             errors["research_interests"] = "Choose up to 20 research interests."
199:         elif any(not interest or len(interest) > 80 or re.search(r"[,\x00-\x1f\x7f]", interest) for interest in selected_interests):
200:             errors["research_interests"] = "Use 1–80 characters per interest, without commas or control characters."
