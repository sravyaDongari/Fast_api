# ================================================================
#  models.py
#  PURPOSE: Define the "shape" of data coming IN and going OUT
#           of your API routes.
#
#  These are Pydantic models — they are NOT database tables.
#  They are used for:
#    - Validating request body data (is price a number? is name given?)
#    - Defining what fields a route expects to receive
#    - Defining what fields a route sends back in the response
#
#  DATABASE MODEL  (database_models.py) = shape of the DB table
#  PYDANTIC MODEL  (models.py)          = shape of the API request/response
# ================================================================

from pydantic import BaseModel
from typing import Optional

# ================================================================
#  PRODUCT SCHEMAS  (your original — unchanged)
# ================================================================

class Product(BaseModel):
    # Optional: id is not required when creating (DB auto-assigns it)
    id: Optional[int] = None
    name: str
    description: str
    price: float
    quantity: int


# ================================================================
#  USER SCHEMAS  (NEW)
# ================================================================

class UserCreate(BaseModel):
    # ---------------------------------------------------------------
    #  Used when: POST /auth/register
    #
    #  We use plain str for email instead of EmailStr
    #  so you don't need to install pydantic[email] separately.
    #  The uniqueness check in main.py handles duplicate emails.
    # ---------------------------------------------------------------
    name: str
    email: str       # plain str — no extra package needed
    password: str    # plain password — hashed in main.py before saving
    role: str = "user"  # optional — defaults to "user" if not sent


class UserLogin(BaseModel):
    # Used when: POST /auth/login (JSON version)
    email: str
    password: str


class UserOut(BaseModel):
    # ---------------------------------------------------------------
    #  Used when: sending user info BACK in the login/refresh response
    #
    #  IMPORTANT: password_hash is NOT included here.
    #  Never send the password hash back to the client — ever.
    # ---------------------------------------------------------------
    id: int
    name: str
    email: str
    role: str   # "user" or "admin" — React uses this to show/hide buttons

    # from_attributes=True lets Pydantic read from SQLAlchemy objects.
    # Without this, converting a DB User object → UserOut would crash.
    model_config = {"from_attributes": True}


# ================================================================
#  TOKEN SCHEMA  (NEW)
#  Shape of the response from /auth/login and /auth/refresh
# ================================================================

class TokenResponse(BaseModel):
    access_token: str        # short-lived JWT (15 min) — stored in JS memory
    token_type: str = "bearer"
    user: UserOut            # basic user info for the frontend
    # NOTE: refresh token is NOT here — it's sent as an httpOnly cookie