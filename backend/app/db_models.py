from sqlalchemy import Column, Integer, String, Text, Boolean, DateTime, ForeignKey, func
from sqlalchemy.sql import func
from .database import db

class User(db.Model):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    username = Column(String(255), unique=True, nullable=False, index=True)
    name = Column(String(255))
    institution = Column(String(255))
    role = Column(String(100))
    research_interests = Column(Text)
    bio = Column(Text)
    avatar_url = Column(String(255))
    created_at = Column(DateTime, server_default=func.now())
    google_sub = Column(String(255), unique=True, nullable=True)
    
    # Permissions
    is_admin = Column(Boolean, nullable=False, default=False, server_default=db.false())

    # Profile Links
    orcid_url = Column(String(255))
    twitter_url = Column(String(255))
    linkedin_url = Column(String(255))
    website_url = Column(String(255))
    additional_link_list = Column(Text) # JSON string of objects: [{"label": "...", "url": "..."}]
    
    # Research Data
    interest_list = Column(Text) # JSON string of lists: ["interest1", "interest2"]
    research_groups = Column(Text) # JSON string of lists: [["group1", "group2"]]
    collaborators = Column(Text) # JSON string of objects: [{"username": "...", "count": 10}]

    def __repr__(self):
        return f"<User {self.username}>"
