import os
from pathlib import Path
import tempfile

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pgserver
import pytest

from app.core.config import get_settings
from app.core.database import get_session_factory, reset_engine_cache
from app.core.rate_limit import rate_limiter
from app.services.seed_service import seed_admin_from_env, seed_bengaluru_demo_data

BACKEND_DIR = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="session")
def pg_uri():
    tmp_dir = tempfile.mkdtemp(prefix="fg_pg_test_")
    server = pgserver.get_server(tmp_dir)
    uri = server.get_uri().replace("postgresql://", "postgresql+pg8000://")
    os.environ["DATABASE_URL"] = uri
    os.environ["SEED_ADMIN_EMAIL"] = "admin.test@floodguard.demo"
    os.environ["SEED_ADMIN_PASSWORD"] = "AdminTestPass#2026"
    get_settings.cache_clear()
    reset_engine_cache()

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", uri)
    command.upgrade(cfg, "head")

    SessionFactory = get_session_factory(uri)
    with SessionFactory() as db:
        seed_bengaluru_demo_data(db)
        seed_admin_from_env(db)

    yield uri

    reset_engine_cache()
    server.cleanup()


@pytest.fixture()
def db_session(pg_uri):
    SessionFactory = get_session_factory(pg_uri)
    db = SessionFactory()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture()
def client(pg_uri):
    from app.main import create_app

    rate_limiter.reset()
    app = create_app()
    with TestClient(app) as c:
        yield c
