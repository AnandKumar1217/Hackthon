import argparse
import sys

from app.core.database import get_session_factory
from app.services.seed_service import seed_admin_from_env, seed_bengaluru_demo_data


def main() -> int:
    parser = argparse.ArgumentParser(description="FLOODGUARD Backend CLI")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("seed-demo", help="Seed synthetic Bengaluru demonstration data")
    sub.add_parser("seed-admin", help="Create/update ADMIN user from SEED_ADMIN_* env vars")

    args = parser.parse_args()
    SessionFactory = get_session_factory()
    with SessionFactory() as db:
        if args.command == "seed-demo":
            res = seed_bengaluru_demo_data(db)
            print("Seed demo result:", res)
        elif args.command == "seed-admin":
            admin = seed_admin_from_env(db)
            print(f"Provisioned ADMIN user: {admin.email} (id={admin.id})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
