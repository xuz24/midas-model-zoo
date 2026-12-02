1: from datetime import datetime, timezone
2: from urllib.parse import urlsplit
3: 
4: 
5: def profile_picture_url(value):
6:     if not isinstance(value, str) or len(value) > 2048:
7:         return None
8:     try:
9:         parsed = urlsplit(value)
10:         return value if parsed.scheme == "https" and parsed.hostname and not parsed.username and not parsed.password else None
11:     except ValueError:
12:         return None
13: 
14: from .database import db
15: from .profile_links import PROFILE_LINK_FIELDS, normalize_profile_link
16: 
17: 
18: class User(db.Model):
19:     __tablename__ = "users"
20: 
21:     id = db.Column(db.Integer, primary_key=True)
22:     username = db.Column(
23:         db.String(30),
24:         unique=True,
25:         nullable=False
26:     )
27:     google_sub = db.Column(
28:         db.String(255),
29:         unique=True,
30:         nullable=False
31:     )
32:     email = db.Column(db.String(320))
33:     name = db.Column(db.String(255))
34:     picture_url = db.Column(db.String(2048))
35:     institution = db.Column(db.String(255))
36:     role = db.Column(db.String(255))
37:     research_interests = db.Column(db.String(1000))
38:     bio = db.Column(db.Text)
39:     github_url = db.Column(db.String(2048))
40:     google_scholar_url = db.Column(db.String(2048))
41:     researchgate_url = db.Column(db.String(2048))
42:     orcid_url = db.Column(db.String(2048))
43:     website_url = db.Column(db.String(2048))
44:     other_url = db.Column(db.String(2048))
45:     additional_links = db.Column(db.JSON)
46: 
47:     created_at = db.Column(
48:         db.DateTime(timezone=True),
49:         default=lambda: datetime.now(timezone.utc)
50:     )
51: 
52:     @property
53:     def avatar_url(self):
54:         return profile_picture_url(self.picture_url)
55: 
56:     @property
57:     def interest_list(self):
58:         return [item.strip() for item in (self.research_interests or "").split(",") if item.strip()]
59: 
60:     @property
61:     def additional_link_list(self):
62:         links = list(self.additional_links or [])
63:         # Keep previously saved Other links editable in More links.
64:         if self.other_url and not any(link.get("url") == self.other_url for link in links):
65:             links.insert(0, {"label": "", "url": self.other_url})
66:         return links
67: 
68:     @property
69:     def profile_links(self):
70:         return [(label, url) for field, label, _ in PROFILE_LINK_FIELDS
71:                 if (url := normalize_profile_link(getattr(self, field) or "", field))] + [
72:                     (link.get("label") or "Other", url) for link in self.additional_link_list
73:                     if (url := normalize_profile_link(link.get("url", ""), "other_url"))]
