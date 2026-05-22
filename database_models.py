# ================================================================
#  database_models.py
#  PURPOSE: Define the shape of your PostgreSQL tables in Python.
#
#  SQLAlchemy reads these classes and creates the actual tables
#  in your database. Each class = one table. Each Column = one column.
#
#  When you run the app, this line in main.py creates all tables:
#    Base.metadata.create_all(bind=engine)
#
#  Tables in this file:
#    1. Product      — your original table (one column added: user_id)
#    2. User         — NEW: stores login accounts
#    3. RefreshToken — NEW: stores refresh tokens for logout control
# ================================================================

from sqlalchemy.ext.declarative import declarative_base
from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Boolean
from datetime import datetime


# ----------------------------------------------------------------
#  Base
#
#  All your table classes must inherit from Base.
#  This is how SQLAlchemy knows they are database tables.
#  Think of it as the "parent" that gives them their database powers.
# ----------------------------------------------------------------
Base = declarative_base()


# ================================================================
#  TABLE 1: Product  (your original table — one column added)
# ================================================================
class Product(Base):

    # The actual table name in PostgreSQL
    __tablename__ = "product"

    # INTEGER column, primary key (unique ID for each row)
    # index=True makes lookups by id faster
    id          = Column(Integer, primary_key=True, index=True)

    name        = Column(String)   # e.g. "Laptop"
    description = Column(String)   # e.g. "A powerful laptop"
    price       = Column(Float)    # e.g. 999.99
    quantity    = Column(Integer)  # e.g. 30

    # ----------------------------------------------------------------
    #  NEW COLUMN: user_id  (ownership link)
    #
    #  CONCEPT: Resource Ownership
    #
    #  This column answers: "who created this product?"
    #
    #  ForeignKey("users.id") means:
    #    - this value must exist in the users table's id column
    #    - it creates a link between the two tables
    #
    #  How ownership check works in main.py:
    #    When someone sends PUT /products/5, we look up product 5,
    #    then check:  product.user_id == current_user.id
    #    If they don't match → 403 Forbidden (not your product)
    #    If they match       → allow the update
    #
    #  nullable=True means this can be NULL (empty).
    #  We need this because your 4 existing seed products
    #  (Phone, Laptop, Pen, Table) were created before auth existed.
    #  They have no owner. Without nullable=True, the app would crash
    #  trying to insert those rows without a user_id.
    # ----------------------------------------------------------------
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)


# ================================================================
#  TABLE 2: User  (NEW)
#
#  CONCEPT: Authentication — who can log in?
#
#  This table stores every person who has an account in your app.
#  When someone registers, a new row is created here.
#  When someone logs in, we look up their email and verify password.
# ================================================================
class User(Base):

    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)

    # Their display name, e.g. "Sravya"
    name = Column(String, nullable=False)

    # Email is used as the login username.
    # unique=True means two users cannot share the same email.
    # index=True makes the email lookup during login much faster.
    email = Column(String, unique=True, index=True, nullable=False)

    # ----------------------------------------------------------------
    #  password_hash  — the most important security decision
    #
    #  We NEVER store the real password. Ever.
    #  Reason: if your database is stolen, attackers get nothing useful.
    #
    #  When user registers with password "mypassword":
    #    bcrypt.hash("mypassword") → "$2b$12$EixZaYVK1fsbw1Zfbx..."
    #    We store that scrambled string here.
    #
    #  When user logs in with "mypassword":
    #    bcrypt.verify("mypassword", stored_hash) → True or False
    #    We COMPARE hashes — we never "un-scramble" the hash.
    #    Even you (the developer) cannot see their real password.
    # ----------------------------------------------------------------
    password_hash = Column(String, nullable=False)

    # ----------------------------------------------------------------
    #  role  — controls what the user is allowed to do
    #
    #  "user"  → can create products, edit/delete only their own
    #  "admin" → can edit/delete ANY product, no ownership check
    #
    #  default="user" means every new signup gets "user" role.
    #  To make someone an admin, you manually update this in the DB:
    #    UPDATE users SET role='admin' WHERE email='you@email.com';
    # ----------------------------------------------------------------
    role = Column(String, default="user")

    # ----------------------------------------------------------------
    #  is_active  — enable/disable accounts without deleting them
    #
    #  True  (default) → account works normally
    #  False           → login is rejected even with correct password
    #
    #  Useful for banning a user or temporarily disabling an account.
    #  Safer than deleting — you keep the history but block access.
    # ----------------------------------------------------------------
    is_active = Column(Boolean, default=True)

    # Automatically records when this account was created.
    # datetime.utcnow is called at insert time (not at class definition time).
    created_at = Column(DateTime, default=datetime.utcnow)


# ================================================================
#  TABLE 3: RefreshToken  (NEW)
#
#  CONCEPT: Refresh tokens + logout control
#
#  QUICK RECAP of the two-token system:
#    Access token  → lives 15 minutes, stored in JS memory
#                    sent with every API request
#                    cannot be cancelled (just expires)
#
#    Refresh token → lives 30 days, stored in this table
#                    used ONLY to get a new access token
#                    CAN be cancelled → this is how logout works
#
#  Why store refresh tokens in the database?
#    Because we need to be able to REVOKE them.
#    When user logs out → we set revoked_at = now()
#    Next time they try to refresh → we find revoked_at is set → reject
#    This is the only way to make "logout" truly work with JWTs.
# ================================================================
class RefreshToken(Base):

    __tablename__ = "refresh_tokens"

    id = Column(Integer, primary_key=True, index=True)

    # Links this token to a specific user.
    # If the user is deleted, their tokens are also deleted (cascade).
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)

    # ----------------------------------------------------------------
    #  token_hash  — we hash refresh tokens, just like passwords
    #
    #  We never store the raw token string.
    #  Reason: same as passwords — if DB leaks, hashes are useless.
    #
    #  The real token goes to the user's browser as an httpOnly cookie.
    #  When they send it back, we hash it and look up the hash in DB.
    #
    #  We use SHA-256 for this (not bcrypt — speed doesn't matter here
    #  because the token is already random and very long).
    # ----------------------------------------------------------------
    token_hash = Column(String, unique=True, nullable=False)

    # When this token stops working naturally (30 days from creation).
    # Even if not revoked, an expired token is rejected.
    expires_at = Column(DateTime, nullable=False)

    # ----------------------------------------------------------------
    #  revoked_at  — the logout mechanism
    #
    #  NULL (None)   → token is active, user is logged in
    #  (a datetime)  → token was cancelled (user logged out)
    #
    #  In main.py, when checking a refresh token, we always verify:
    #    1. token exists in DB         (not a fake token)
    #    2. revoked_at IS NULL         (not logged out)
    #    3. expires_at > current time  (not expired)
    #  All three must pass. Fail any one → 401 Unauthorized.
    # ----------------------------------------------------------------
    revoked_at = Column(DateTime, nullable=True, default=None)

    # Auto-recorded when this token was first created (on login).
    created_at = Column(DateTime, default=datetime.utcnow)