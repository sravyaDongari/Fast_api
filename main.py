# ================================================================
#  main.py
#  PURPOSE: The heart of your FastAPI backend.
#           Every API route lives here.
#
#  HOW FastAPI WORKS IN ONE LINE:
#    You write Python functions and decorate them with @app.get()
#    or @app.post() etc. FastAPI turns them into HTTP endpoints
#    automatically — no extra setup needed.
#
#  ROUTES IN THIS FILE:
#
#  Auth routes:
#    POST /auth/register            → create a new account
#    POST /auth/login               → log in, get tokens
#    POST /auth/refresh             → get new access token silently
#    POST /auth/logout              → revoke session
#
#  Product routes:
#    GET    /products               → get all products
#    GET    /products/{id}          → get one product
#    POST   /products               → create a product
#    PUT    /products/{id}          → update (owner or admin only)
#    DELETE /products/{id}          → delete (admin only)
#
#  Admin routes:
#    GET /admin/users               → list all users (admin only)
#    PUT /admin/users/{id}/role     → change a user's role (admin only)
# ================================================================


# ================================================================
#  IMPORTS
#  We bring in tools from other libraries we installed.
# ================================================================

from fastapi import Depends, FastAPI, HTTPException, Response, Request
# FastAPI      → the main framework class that creates our app
# Depends      → used to inject shared logic into routes (like auth checks)
# HTTPException → how we send error responses (404, 401, 403 etc.)
# Response     → lets us set cookies on the outgoing response
# Request      → lets us read cookies from the incoming request

from fastapi.middleware.cors import CORSMiddleware
# Middleware that allows your React app (port 3000) to talk to
# FastAPI (port 8000). Without this, the browser blocks the request.

from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
# OAuth2PasswordBearer      → reads the "Authorization: Bearer <token>" header
# OAuth2PasswordRequestForm → reads username+password from form data (login)

from sqlalchemy.orm import Session
# Session is the type hint for our database connection object

from datetime import datetime, timedelta
# datetime  → get current time (for token expiry)
# timedelta → add time durations (e.g. "now + 15 minutes")

import hashlib
# Used to hash refresh tokens with SHA-256 before storing in DB

import secrets
# Used to generate cryptographically random refresh tokens
# Much safer than random.random() for security purposes

import jwt
# PyJWT library — creates and verifies JWT access tokens

from passlib.context import CryptContext
# Handles bcrypt password hashing and verification

# Our own files:
from models import Product, UserCreate, UserOut, TokenResponse
# Pydantic schemas — define the shape of request/response data

from database import session, engine
# session → factory to create DB sessions
# engine  → the actual PostgreSQL connection

import database_models
# SQLAlchemy table classes (User, Product, RefreshToken)


# ================================================================
#  CREATE THE APP
#  This one line creates your entire FastAPI application.
# ================================================================
app = FastAPI()


# ================================================================
#  CORS MIDDLEWARE
#
#  CORS = Cross-Origin Resource Sharing
#
#  THE PROBLEM:
#    Your React app runs on http://localhost:3000
#    Your FastAPI runs on http://localhost:8000
#    These are different "origins" (different ports = different origin)
#    Browsers BLOCK requests between different origins by default
#    for security reasons.
#
#  THE FIX:
#    This middleware adds a special header to every response:
#      Access-Control-Allow-Origin: http://localhost:3000
#    The browser sees this header and allows the request through.
#
#  allow_origins     → which frontend URLs are allowed to call us
#  allow_credentials → must be True to allow cookies (refresh token)
#  allow_methods     → which HTTP methods are allowed (GET, POST etc.)
#  allow_headers     → which request headers are allowed
# ================================================================
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,   # REQUIRED for httpOnly cookie to work
    allow_methods=["*"],      # allow all methods
    allow_headers=["*"],      # allow all headers
)


# ================================================================
#  CREATE DATABASE TABLES
#
#  This reads all the classes in database_models.py (Product, User,
#  RefreshToken) and creates their tables in PostgreSQL if they
#  don't already exist.
#
#  Safe to run every time — it skips tables that already exist.
#  It does NOT delete or change existing data.
# ================================================================
database_models.Base.metadata.create_all(bind=engine)


# ================================================================
#  CONFIGURATION CONSTANTS
#  Values used throughout the file — defined once at the top
#  so they are easy to find and change.
# ================================================================

# The secret key used to SIGN JWT tokens.
# Think of it as a stamp — only your server knows this stamp.
# Anyone with the token can READ it, but cannot FAKE a new one
# without knowing this secret.
# In production: store this in a .env file, never hardcode it.
JWT_SECRET = "your-very-secret-key-change-this-in-production"

# The algorithm used to sign the JWT.
# HS256 = HMAC with SHA-256. This is the standard choice.
JWT_ALGORITHM = "HS256"

# How long the access token is valid.
# SHORT on purpose — if stolen, it only works for 15 minutes.
ACCESS_TOKEN_EXPIRE_MINUTES = 15

# How long the refresh token is valid.
# Longer because it lives in a secure httpOnly cookie,
# not in JavaScript memory where it could be stolen.
REFRESH_TOKEN_EXPIRE_DAYS = 30


# ================================================================
#  SECURITY TOOLS
# ================================================================

# ----------------------------------------------------------------
#  pwd_context — password hashing tool
#
#  CryptContext wraps the bcrypt algorithm.
#  bcrypt is intentionally slow (takes ~100ms per hash).
#  This makes brute-force attacks impractical.
#
#  schemes=["bcrypt"]  → use bcrypt algorithm
#  deprecated="auto"   → automatically handle old hash formats
# ----------------------------------------------------------------
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# ----------------------------------------------------------------
#  oauth2_scheme — token extractor
#
#  When a route uses Depends(oauth2_scheme), FastAPI automatically
#  reads the "Authorization" header and extracts the token.
#
#  Header format the client sends:
#    Authorization: Bearer eyJhbGciOiJIUzI1NiJ9...
#
#  tokenUrl="/auth/login" → metadata shown in the /docs UI only
# ----------------------------------------------------------------
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")


# ================================================================
#  DATABASE DEPENDENCY
#
#  This function is used in every route that needs database access.
#  Routes declare it like:  db: Session = Depends(get_db)
#
#  HOW THE yield PATTERN WORKS:
#    1. Route is called by the client
#    2. FastAPI calls get_db() first
#    3. db = session() opens a new database session (connection)
#    4. "yield db" hands the session to the route function
#    5. Route runs and uses db to query PostgreSQL
#    6. Route finishes (even if it crashes with an error)
#    7. Code after yield runs → db.close() closes the connection
#
#  WHY yield instead of return?
#    Because we need the cleanup (db.close()) to ALWAYS happen
#    even when the route throws an error. yield guarantees this.
# ================================================================
def get_db():
    db = session()      # open a new database session
    try:
        yield db        # give it to the route function
    finally:
        db.close()      # always close it when route is done


# ================================================================
#  HELPER FUNCTIONS
#  Small reusable functions used by the routes below.
# ================================================================

def hash_password(plain_password: str) -> str:
    # Takes a plain password like "mypassword123"
    # Returns a bcrypt hash like "$2b$12$EixZaYVK1fsbw1Zfbx..."
    # We store only the hash in the database — NEVER the plain password.
    return pwd_context.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    # Takes the plain password the user typed at login
    # and the hash that was stored in the database at registration.
    # Returns True if they match, False if not.
    # It does NOT decrypt the hash — it hashes the input and compares.
    return pwd_context.verify(plain_password, hashed_password)


def create_access_token(user: database_models.User) -> str:
    # ----------------------------------------------------------------
    #  Creates a JWT access token for a given user.
    #
    #  A JWT has 3 parts separated by dots: header.payload.signature
    #
    #  We put user info in the PAYLOAD (middle part).
    #  The payload is readable by anyone — it is NOT encrypted.
    #  But it IS signed — nobody can modify it without breaking the signature.
    #
    #  "sub"   → subject (standard JWT field = who the token is for)
    #  "email" → included for convenience (saves a DB lookup in routes)
    #  "role"  → so routes can check role without an extra DB query
    #  "exp"   → expiry time — jwt.decode() checks this automatically
    # ----------------------------------------------------------------
    payload = {
        "sub": str(user.id),     # user's database id as a string
        "email": user.email,
        "role": user.role,       # "admin" or "user"
        "exp": datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
    }
    # jwt.encode() signs the payload with our secret and returns a string
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def hash_refresh_token(raw_token: str) -> str:
    # ----------------------------------------------------------------
    #  Hashes a refresh token with SHA-256 before storing in DB.
    #
    #  WHY HASH THE REFRESH TOKEN?
    #    If your database is stolen, attackers get hashes — useless.
    #    A SHA-256 hash cannot be reversed to get the original token.
    #
    #  WHY SHA-256 and not bcrypt (like passwords)?
    #    Refresh tokens are already 128 random characters — very strong.
    #    bcrypt's slowness is needed for short human-chosen passwords.
    #    For long random tokens, SHA-256 is fast and perfectly secure.
    # ----------------------------------------------------------------
    return hashlib.sha256(raw_token.encode()).hexdigest()


def get_current_user(
    token: str = Depends(oauth2_scheme),  # extracts token from Authorization header
    db: Session = Depends(get_db)
) -> database_models.User:
    # ----------------------------------------------------------------
    #  This is a DEPENDENCY used to protect routes.
    #
    #  When a route declares:  current_user = Depends(get_current_user)
    #  FastAPI runs THIS function BEFORE the route function.
    #  If it succeeds → route runs, current_user is available inside it.
    #  If it fails    → route NEVER runs, error is returned to the client.
    #
    #  STEPS:
    #    1. oauth2_scheme extracts the token from the Authorization header
    #    2. jwt.decode() verifies the signature and checks if expired
    #    3. We read the user_id from the token payload
    #    4. We look up the user in the database to confirm they still exist
    #    5. We check the account is active (not banned)
    #    6. Return the user object → route receives it as current_user
    # ----------------------------------------------------------------
    try:
        # Decode and verify the token.
        # Raises ExpiredSignatureError if past the 15 minute window.
        # Raises InvalidTokenError if fake, tampered, or malformed.
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])

        # "sub" is the user id we stored when creating the token
        user_id = int(payload.get("sub"))

    except jwt.ExpiredSignatureError:
        # Token is too old — client should call /auth/refresh
        raise HTTPException(status_code=401, detail="Token expired")

    except jwt.InvalidTokenError:
        # Token is fake, tampered, or malformed
        raise HTTPException(status_code=401, detail="Invalid token")

    # Look up the actual user in PostgreSQL.
    # This catches edge cases like: user deleted after token was issued.
    user = db.query(database_models.User).filter(
        database_models.User.id == user_id
    ).first()

    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    if not user.is_active:
        # Account was disabled — block access even with a valid token
        raise HTTPException(status_code=401, detail="Account is disabled")

    return user  # this becomes current_user in the route


def require_admin(current_user: database_models.User = Depends(get_current_user)):
    # ----------------------------------------------------------------
    #  A stricter version of get_current_user.
    #  Used on routes that ONLY admins can access.
    #
    #  It first runs get_current_user (via Depends) to verify the token,
    #  then additionally checks that the role is "admin".
    #
    #  HTTP status codes:
    #    401 Unauthorized → "I don't know who you are" (no/bad token)
    #    403 Forbidden    → "I know who you are, but you can't do this"
    # ----------------------------------------------------------------
    if current_user.role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Admin access required"
        )
    return current_user


# ================================================================
#  SEED DATA
#  Default products inserted when the database is empty.
#  Runs once automatically when the app starts for the first time.
# ================================================================
initial_products = [
    Product(id=1, name="Phone",  description="A smartphone",     price=699.99, quantity=50),
    Product(id=2, name="Laptop", description="A powerful laptop", price=999.99, quantity=30),
    Product(id=3, name="Pen",    description="A blue ink pen",    price=1.99,   quantity=100),
    Product(id=4, name="Table",  description="A wooden table",    price=199.99, quantity=20),
]


def init_db():
    # Open a DB session and check if any products exist.
    # If the table is empty, insert all seed products.
    db = session()
    count = db.query(database_models.Product).count()
    if count == 0:
        for product in initial_products:
            # product.model_dump() converts Pydantic object → Python dict
            # {"id":1, "name":"Phone", "description":..., ...}
            # **dict unpacks it as keyword arguments to the constructor
            db_product = database_models.Product(**product.model_dump())
            db.add(db_product)
        db.commit()  # save all inserted rows in one database transaction
    db.close()


init_db()  # called immediately when the app starts


# ================================================================
#  BASIC ROUTE
# ================================================================

@app.get("/")
def greet():
    # Simple check — open http://localhost:8000 to verify the server runs
    return "Hello world"


# ================================================================
#  AUTH ROUTES
# ================================================================

# ----------------------------------------------------------------
#  POST /auth/register
#  Purpose: Create a new user account
#  Body (JSON): { name, email, password, role }
#  Returns: success message
# ----------------------------------------------------------------
@app.post("/auth/register")
def register(user_data: UserCreate, db: Session = Depends(get_db)):
    # user_data is automatically parsed and validated from the JSON body
    # by Pydantic using our UserCreate schema defined in models.py

    # STEP 1: Check if this email is already taken
    # .filter() adds a WHERE clause → WHERE email = user_data.email
    # .first()  → LIMIT 1, returns None if not found
    existing = db.query(database_models.User).filter(
        database_models.User.email == user_data.email
    ).first()

    if existing:
        # 400 Bad Request = the client sent invalid/duplicate data
        raise HTTPException(status_code=400, detail="Email already registered")

    # STEP 2: Validate the role value
    # Only "admin" or "user" are allowed.
    # If someone sends role="superuser" or anything else → default to "user"
    chosen_role = user_data.role if user_data.role in ("admin", "user") else "user"

    # STEP 3: Create the new User object
    # We hash the password BEFORE saving — plain text is never stored
    new_user = database_models.User(
        name=user_data.name,
        email=user_data.email,
        password_hash=hash_password(user_data.password),  # hashed!
        role=chosen_role,
    )

    # STEP 4: Save to PostgreSQL
    db.add(new_user)      # stage the new row (not saved yet)
    db.commit()           # write it to the database
    db.refresh(new_user)  # reload from DB to get the auto-assigned id

    return {"message": "Account created successfully"}


# ----------------------------------------------------------------
#  POST /auth/login
#  Purpose: Verify credentials and issue tokens
#  Body (form data): username (email) + password
#  Returns: access_token in JSON body + refresh_token as httpOnly cookie
#
#  WHY FORM DATA and not JSON?
#    OAuth2PasswordRequestForm is the FastAPI standard for login.
#    It expects "application/x-www-form-urlencoded" content type.
#    React sends: new URLSearchParams({ username: email, password })
#    The field is called "username" even though we store email in it.
# ----------------------------------------------------------------
@app.post("/auth/login", response_model=TokenResponse)
def login(
    response: Response,                                # needed to set the cookie
    form_data: OAuth2PasswordRequestForm = Depends(),  # reads form fields automatically
    db: Session = Depends(get_db)
):
    # STEP 1: Find the user by email in the database
    user = db.query(database_models.User).filter(
        database_models.User.email == form_data.username
    ).first()

    # STEP 2: Verify email exists AND password is correct
    # We check both in one condition on purpose.
    # This prevents "email enumeration" — attacker can't tell
    # whether the email exists because the error is always the same.
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Incorrect email or password")

    if not user.is_active:
        raise HTTPException(status_code=401, detail="Account is disabled")

    # STEP 3: Create the access token (short-lived JWT, expires in 15 min)
    access_token = create_access_token(user)

    # STEP 4: Create the refresh token (long-lived, stored in DB)
    # secrets.token_hex(64) → 128 random hex characters
    # This is cryptographically secure — impossible to guess
    raw_refresh_token = secrets.token_hex(64)

    # Hash it before storing in the database
    token_hash = hash_refresh_token(raw_refresh_token)

    # Save the hashed token to the refresh_tokens table
    db_refresh_token = database_models.RefreshToken(
        user_id=user.id,
        token_hash=token_hash,
        expires_at=datetime.utcnow() + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
        revoked_at=None,  # NULL = this token is active (not logged out)
    )
    db.add(db_refresh_token)
    db.commit()

    # STEP 5: Send refresh token as httpOnly cookie
    # httpOnly=True  → JavaScript CANNOT read this cookie at all
    #                  this protects against XSS attacks
    # secure=False   → works on HTTP (set True in production with HTTPS)
    # samesite="lax" → browser only sends cookie to same site → blocks CSRF
    # max_age        → how long cookie lives in browser (in seconds)
    response.set_cookie(
        key="refresh_token",
        value=raw_refresh_token,    # send the RAW token to the browser
        httponly=True,
        secure=False,
        samesite="lax",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )

    # STEP 6: Return access token + user info in the JSON body
    # The refresh token is NOT in this JSON — it went into the cookie above
    return TokenResponse(
        access_token=access_token,
        token_type="bearer",
        user=UserOut.model_validate(user),  # converts SQLAlchemy object → Pydantic schema
    )


# ----------------------------------------------------------------
#  POST /auth/refresh
#  Purpose: Issue a new access token using the refresh cookie
#  Cookie: refresh_token (browser sends this automatically)
#  Returns: new access_token in JSON + rotated refresh cookie
#
#  WHEN IS THIS CALLED BY REACT?
#    1. On page load → restoreSession() checks if there's an active session
#    2. When a request gets 401 "Token expired" → the axios interceptor
#       silently calls this and retries the original failed request
# ----------------------------------------------------------------
@app.post("/auth/refresh", response_model=TokenResponse)
def refresh_token(
    response: Response,
    request: Request,    # needed to read the incoming cookie
    db: Session = Depends(get_db)
):
    # STEP 1: Read the refresh token from the httpOnly cookie
    # The browser sends this cookie automatically — we just read it
    raw_token = request.cookies.get("refresh_token")

    if not raw_token:
        # No cookie → user was never logged in or browser cleared cookies
        raise HTTPException(status_code=401, detail="No refresh token")

    # STEP 2: Hash the received token and look it up in the database
    # We stored the hash (not the raw token) in the DB at login time
    token_hash = hash_refresh_token(raw_token)
    db_token = db.query(database_models.RefreshToken).filter(
        database_models.RefreshToken.token_hash == token_hash
    ).first()

    # STEP 3: Validate — all 3 checks must pass
    if not db_token:
        # Hash not found in DB → this is a fake or already deleted token
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    if db_token.revoked_at is not None:
        # revoked_at was set → user logged out → must log in again
        raise HTTPException(status_code=401, detail="Refresh token revoked")

    if db_token.expires_at < datetime.utcnow():
        # 30 days have passed → token naturally expired → must log in again
        raise HTTPException(status_code=401, detail="Refresh token expired")

    # STEP 4: Get the user this token belongs to
    user = db.query(database_models.User).filter(
        database_models.User.id == db_token.user_id
    ).first()

    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="User not found or disabled")

    # STEP 5: Create a new access token for this user
    new_access_token = create_access_token(user)

    # STEP 6: ROTATE the refresh token
    # Rotation = delete the old token + create a brand new one
    #
    # WHY ROTATE?
    #   Security measure. If a refresh token is stolen and used by an
    #   attacker, the next time the real user tries to refresh, the old
    #   token is already gone → they get logged out → they notice
    #   something is wrong → they change their password.
    #   Without rotation, a stolen token works silently until it expires.
    db.delete(db_token)  # delete the old token from the database

    new_raw_refresh = secrets.token_hex(64)         # generate new random token
    new_hash = hash_refresh_token(new_raw_refresh)  # hash it

    # Save the new token to the database
    db.add(database_models.RefreshToken(
        user_id=user.id,
        token_hash=new_hash,
        expires_at=datetime.utcnow() + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
    ))
    db.commit()  # delete old + insert new in one transaction

    # Send the new refresh token as a cookie (replaces the old one)
    response.set_cookie(
        key="refresh_token",
        value=new_raw_refresh,
        httponly=True,
        secure=False,
        samesite="lax",
        max_age=REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )

    return TokenResponse(
        access_token=new_access_token,
        token_type="bearer",
        user=UserOut.model_validate(user),
    )


# ----------------------------------------------------------------
#  POST /auth/logout
#  Purpose: Revoke the refresh token so it can never be used again
#  Cookie: refresh_token
#  Returns: success message
#
#  WHAT HAPPENS AFTER LOGOUT?
#    - refresh token is marked revoked in DB → no new access tokens
#    - cookie is deleted from browser → browser won't send it anymore
#    - the current access token still works for up to 15 more minutes
#      (this is acceptable — JWTs cannot be instantly cancelled)
# ----------------------------------------------------------------
@app.post("/auth/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    # Read the refresh token from the cookie
    raw_token = request.cookies.get("refresh_token")

    if raw_token:
        token_hash = hash_refresh_token(raw_token)

        # Find it in the database
        db_token = db.query(database_models.RefreshToken).filter(
            database_models.RefreshToken.token_hash == token_hash
        ).first()

        if db_token:
            # Mark as revoked by recording the time of logout
            # We don't DELETE it — we keep it for audit trail
            # (so we know when this session was ended)
            db_token.revoked_at = datetime.utcnow()
            db.commit()

    # Delete the cookie from the browser
    # This runs even if the token wasn't found — still clears the browser
    response.delete_cookie("refresh_token")

    return {"message": "Logged out successfully"}


# ================================================================
#  PRODUCT ROUTES
#
#  All routes here require a valid access token.
#  This is enforced by:  current_user = Depends(get_current_user)
#
#  If the request has no token or a bad token:
#    → get_current_user raises 401
#    → the route function never runs
#    → the client gets an Unauthorized error
# ================================================================

# ----------------------------------------------------------------
#  GET /products
#  Returns all products from the database.
#  Any logged-in user (admin or regular) can access this.
# ----------------------------------------------------------------
@app.get("/products")
def get_all_products(
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(get_current_user)
    # current_user is not used inside the function
    # but declaring it enforces the "must be logged in" requirement
):
    # SELECT * FROM product
    return db.query(database_models.Product).all()


# ----------------------------------------------------------------
#  GET /products/{product_id}
#  Returns a single product by its id.
#  Any logged-in user can access this.
#
#  {product_id} in the URL is a PATH PARAMETER.
#  FastAPI reads it from the URL and passes it as the argument.
#  Example: GET /products/3 → product_id = 3
# ----------------------------------------------------------------
@app.get("/products/{product_id}")
def get_product_by_id(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(get_current_user)
):
    # SELECT * FROM product WHERE id = product_id LIMIT 1
    db_product = db.query(database_models.Product).filter(
        database_models.Product.id == product_id
    ).first()

    if db_product:
        return db_product

    # 404 Not Found = this resource does not exist
    raise HTTPException(status_code=404, detail="Product not found")


# ----------------------------------------------------------------
#  POST /products
#  Creates a new product.
#  Any logged-in user can create products.
#  The product is linked to the creator via user_id column.
# ----------------------------------------------------------------
@app.post("/products")
def create_product(
    product: Product,   # Pydantic reads and validates the JSON request body
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(get_current_user)
):
    new_product = database_models.Product(
        name=product.name,
        description=product.description,
        price=product.price,
        quantity=product.quantity,
        user_id=current_user.id,  # record WHO created this product
                                   # this is used in the ownership check in PUT
    )
    db.add(new_product)   # stage the new row
    db.commit()            # write to PostgreSQL

    return {"message": "Product created successfully", "product": product}


# ----------------------------------------------------------------
#  PUT /products/{product_id}
#  Updates an existing product's details.
#
#  WHO IS ALLOWED TO UPDATE?
#    - The user who created the product (product.user_id == current_user.id)
#    - OR an admin (admins can edit any product regardless of owner)
#
#  If a regular user tries to edit someone else's product → 403 Forbidden
# ----------------------------------------------------------------
@app.put("/products/{product_id}")
def update_product(
    product_id: int,
    product: Product,     # new values sent in the request body
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(get_current_user)
):
    # Find the product we want to update
    db_product = db.query(database_models.Product).filter(
        database_models.Product.id == product_id
    ).first()

    if not db_product:
        raise HTTPException(status_code=404, detail="Product not found")

    # OWNERSHIP CHECK:
    # If the current user is NOT admin AND they don't own this product → block
    # If the current user IS admin → skip this check (admins can edit anything)
    if current_user.role != "admin" and db_product.user_id != current_user.id:
        raise HTTPException(
            status_code=403,
            detail="You can only update your own products"
        )

    # Apply the changes — overwrite old values with new ones from request
    db_product.name        = product.name
    db_product.price       = product.price
    db_product.description = product.description
    db_product.quantity    = product.quantity

    db.commit()  # save the changes to PostgreSQL

    return {"message": "Product updated"}


# ----------------------------------------------------------------
#  DELETE /products/{product_id}
#  Permanently deletes a product.
#  ONLY admins can delete — any non-admin gets 403 immediately.
#
#  Notice: we use Depends(require_admin) instead of Depends(get_current_user)
#  require_admin does: verify token → check role → return user or raise 403
# ----------------------------------------------------------------
@app.delete("/products/{product_id}")
def delete_product(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(require_admin)  # admin only
):
    db_product = db.query(database_models.Product).filter(
        database_models.Product.id == product_id
    ).first()

    if not db_product:
        raise HTTPException(status_code=404, detail="Product not found")

    db.delete(db_product)  # mark for deletion
    db.commit()             # permanently remove from PostgreSQL

    return {"message": "Product deleted"}


# ================================================================
#  ADMIN ROUTES
#
#  Only accessible to users with role = "admin".
#  Both routes use Depends(require_admin) which:
#    1. Verifies the access token (must be logged in)
#    2. Checks role == "admin" (must be admin)
#    3. Returns 403 immediately if either check fails
# ================================================================

# ----------------------------------------------------------------
#  GET /admin/users
#  Returns a list of all registered users.
#  Used by the admin panel in React to show and manage users.
#  Password hashes are deliberately NOT included in the response.
# ----------------------------------------------------------------
@app.get("/admin/users")
def get_all_users(
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(require_admin)
):
    # SELECT * FROM users
    users = db.query(database_models.User).all()

    # Build response manually — only include safe fields
    # We deliberately leave out password_hash
    return [
        {
            "id": u.id,
            "name": u.name,
            "email": u.email,
            "role": u.role,
            "is_active": u.is_active,
            "created_at": u.created_at,
        }
        for u in users   # list comprehension: loop over users, build a dict for each
    ]


# ----------------------------------------------------------------
#  PUT /admin/users/{user_id}/role
#  Changes a user's role to "admin" or "user".
#  Body (JSON): { "role": "admin" }  or  { "role": "user" }
#
#  Protections built in:
#    1. Only admins can call this (require_admin dependency)
#    2. Admin cannot change their own role (accidental lockout prevention)
#    3. Only "admin" or "user" are accepted values
# ----------------------------------------------------------------
@app.put("/admin/users/{user_id}/role")
def update_user_role(
    user_id: int,
    body: dict,   # accepts any JSON object — we read "role" key from it below
    db: Session = Depends(get_db),
    current_user: database_models.User = Depends(require_admin)
):
    # Read the new role value from the request body
    new_role = body.get("role")

    # Validate — reject anything that's not exactly "admin" or "user"
    if new_role not in ("admin", "user"):
        raise HTTPException(
            status_code=400,
            detail="Role must be 'admin' or 'user'"
        )

    # Find the user we want to update
    user = db.query(database_models.User).filter(
        database_models.User.id == user_id
    ).first()

    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # Safety check: admin cannot change their own role.
    # If they accidentally clicked "Make User" on themselves,
    # they would lose admin access and couldn't fix it.
    if user.id == current_user.id:
        raise HTTPException(
            status_code=400,
            detail="You cannot change your own role"
        )

    # Apply the change and save
    user.role = new_role
    db.commit()

    return {"message": f"User {user.email} is now {new_role}"}