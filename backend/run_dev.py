"""
Local development launcher for Windows/macOS/Linux without Docker:
1. Starts an embedded PostgreSQL 16 instance (via pgserver) persisted in ./pgdata
2. Runs `alembic upgrade head`
3. Seeds synthetic Bengaluru demonstration data
4. Launches Uvicorn FastAPI on 0.0.0.0:8000
"""
import os
from pathlib import Path
import shutil
import subprocess
import threading

from alembic import command
from alembic.config import Config
import pgserver
import uvicorn

BACKEND_DIR = Path(__file__).resolve().parent
PGDATA_DIR = BACKEND_DIR / "pgdata"


def main() -> None:
    PGDATA_DIR.mkdir(parents=True, exist_ok=True)
    for stale in ("postmaster.pid", "log"):
        p = PGDATA_DIR / stale
        if p.exists():
            try:
                p.unlink()
            except OSError:
                pass
    try:
        server = pgserver.get_server(str(PGDATA_DIR))
    except subprocess.TimeoutExpired:
        shutil.rmtree(PGDATA_DIR, ignore_errors=True)
        PGDATA_DIR.mkdir(parents=True, exist_ok=True)
        server = pgserver.get_server(str(PGDATA_DIR))
    pg_uri = server.get_uri().replace("postgresql://", "postgresql+pg8000://")
    os.environ["DATABASE_URL"] = pg_uri
    print(f"[FLOODGUARD] PostgreSQL 16 running at {pg_uri}")

    try:
        alembic_cfg = Config(str(BACKEND_DIR / "alembic.ini"))
        alembic_cfg.set_main_option("sqlalchemy.url", pg_uri)
        command.upgrade(alembic_cfg, "head")
        print("[FLOODGUARD] Alembic migrations applied (head).")

        from app.core.database import get_session_factory, reset_engine_cache
        from app.integrations.scheduler import sync_all_permitted_sources
        from app.services.seed_service import seed_bengaluru_demo_data

        reset_engine_cache()
        SessionFactory = get_session_factory(pg_uri)
        with SessionFactory() as db:
            res = seed_bengaluru_demo_data(db)
            print(f"[FLOODGUARD] Demo seed status: {res}")

        def _background_startup_sync() -> None:
            try:
                with SessionFactory() as bg_db:
                    sync_res = sync_all_permitted_sources(bg_db, trigger_mode="startup")
                    connected = [r["source_code"] for r in sync_res if r.get("connection_state") == "CONNECTED"]
                    print(f"[FLOODGUARD] Startup integration sync complete. Connected: {connected}")
            except Exception as exc:
                print(f"[FLOODGUARD] Startup integration sync partial warning: {exc}")

        threading.Thread(target=_background_startup_sync, daemon=True).start()

        uvicorn.run("app.main:app", host="0.0.0.0", port=8000, log_level="info")
    finally:
        from app.core.database import reset_engine_cache

        reset_engine_cache()
        server.cleanup()


if __name__ == "__main__":
    main()
