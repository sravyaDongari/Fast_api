# ================================================================
#  database.py
#  PURPOSE: Connect Python to your PostgreSQL database.
#
#  This file does two things:
#    1. Creates the "engine" — the actual connection to Postgres
#    2. Creates the "session factory" — used to open/close DB sessions
#
#  You already had this file working. Nothing is changed here.
#  Just comments added so you understand each line.
# ================================================================

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker


# ----------------------------------------------------------------
#  DATABASE URL
#
#  Format:  postgresql://username:password@host:port/database_name
#
#  Your values:
#    username  = sravya
#    password  = h@rryP0tter  (the %40 is URL-encoding for the @ symbol)
#    host      = localhost     (Postgres is running on your own machine)
#    port      = 5432          (default Postgres port)
#    database  = fastapi       (the database you created)
# ----------------------------------------------------------------
db_url = "postgresql://sravya:h%40rryP0tter@localhost:5432/fastapi"


# ----------------------------------------------------------------
#  ENGINE
#
#  Think of the engine as the "driver" that knows how to talk to
#  PostgreSQL. SQLAlchemy uses it internally to send SQL queries.
#
#  You create it once here and import it wherever needed.
# ----------------------------------------------------------------
engine = create_engine(db_url)


# ----------------------------------------------------------------
#  SESSION FACTORY
#
#  A "session" is like a temporary workspace with the database.
#  You open a session, do some queries, commit, then close it.
#
#  sessionmaker() creates a factory — a blueprint for making sessions.
#  We call it "session" (lowercase) here.
#  In main.py, we call session() to create one actual session.
#
#  autocommit=False  → changes are NOT saved until you call db.commit()
#                      this gives you control — if something fails midway,
#                      none of the changes get saved (safe)
#
#  autoflush=False   → SQLAlchemy won't automatically send pending changes
#                      to the DB before a query. We control this manually.
# ----------------------------------------------------------------
session = sessionmaker(autocommit=False, autoflush=False, bind=engine)