from collections.abc import Generator

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


_engine = None
_SessionLocal = None


def normalize_db_url(raw_url: str) -> str:
    """Normalize postgres:// or postgresql:// URIs to postgresql+pg8000:// for pure-Python driver compatibility."""
    if raw_url.startswith("postgres://"):
        return "postgresql+pg8000://" + raw_url[len("postgres://") :]
    if raw_url.startswith("postgresql://"):
        return "postgresql+pg8000://" + raw_url[len("postgresql://") :]
    return raw_url


def get_engine(database_url: str | None = None):
    global _engine, _SessionLocal
    url = normalize_db_url(database_url or get_settings().DATABASE_URL)
    if _engine is None or (database_url is not None and str(_engine.url) != url):
        _engine = create_engine(
            url,
            pool_pre_ping=True,
            pool_size=10,
            max_overflow=20,
            pool_timeout=15,
            pool_recycle=1800,
            future=True,
        )

        @event.listens_for(_engine, "connect")
        def _set_pg_timeouts(dbapi_conn, _conn_record):
            try:
                cur = dbapi_conn.cursor()
                cur.execute("SET statement_timeout = 15000")
                cur.close()
            except Exception:
                pass

        _SessionLocal = sessionmaker(bind=_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    return _engine


def get_session_factory(database_url: str | None = None):
    get_engine(database_url)
    assert _SessionLocal is not None
    return _SessionLocal


def reset_engine_cache() -> None:
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
    _engine = None
    _SessionLocal = None


def get_db() -> Generator[Session, None, None]:
    SessionFactory = get_session_factory()
    db = SessionFactory()
    try:
        yield db
    finally:
        db.close()


def has_postgis(db: Session) -> bool:
    try:
        row = db.execute(
            text("SELECT 1 FROM pg_extension WHERE extname = 'postgis'")
        ).scalar()
        return bool(row)
    except Exception:
        return False


def check_db_health() -> dict:
    try:
        SessionFactory = get_session_factory()
        with SessionFactory() as db:
            db.execute(text("SELECT 1"))
            postgis_enabled = has_postgis(db)
        return {"connected": True, "postgis_enabled": postgis_enabled}
    except Exception:
        return {"connected": False, "postgis_enabled": False}
