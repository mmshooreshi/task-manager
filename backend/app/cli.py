"""Admin command line.

  python -m app.cli migrate
  python -m app.cli create-admin --email you@example.com --username you [--password ...]
  python -m app.cli reset-password <username-or-email>
  python -m app.cli backup
  python -m app.cli restore <backup.zip>
"""
import argparse
import getpass
import secrets
import sys
from pathlib import Path
from sqlmodel import Session, select


def main(argv=None):
    parser = argparse.ArgumentParser(prog="wandos")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("migrate")
    ca = sub.add_parser("create-admin")
    ca.add_argument("--email", required=True)
    ca.add_argument("--username", required=True)
    ca.add_argument("--password")
    rp = sub.add_parser("reset-password")
    rp.add_argument("who")
    sub.add_parser("backup")
    rs = sub.add_parser("restore")
    rs.add_argument("zip")
    args = parser.parse_args(argv)

    from app.database import engine, run_migrations
    from app.models import User
    from app.core.security import hash_password

    if args.cmd == "migrate":
        run_migrations()
        print("Database is up to date.")
        return
    if args.cmd == "backup":
        from app.core.backup import create_backup
        info = create_backup()
        print(f"Backup written: {info['name']} ({info['size']} bytes)")
        return
    if args.cmd == "restore":
        from app.core.backup import restore_backup
        restore_backup(Path(args.zip))
        print("Restored. Start the app again.")
        return

    run_migrations()
    with Session(engine) as session:
        if args.cmd == "create-admin":
            password = args.password or getpass.getpass("Password: ")
            if len(password) < 8:
                sys.exit("Password must be at least 8 characters.")
            user = session.exec(select(User).where(
                (User.email == args.email.lower()) | (User.username == args.username))).first()
            if user:
                user.role, user.is_active = "admin", True
                user.hashed_password = hash_password(password)
                print(f"Promoted {user.username} to admin and set the password.")
            else:
                user = User(email=args.email.lower(), username=args.username, role="admin",
                            hashed_password=hash_password(password), avatar_emoji="👑", avatar_color="#f59e0b")
                print(f"Created admin {args.username}.")
            session.add(user)
            session.commit()
        elif args.cmd == "reset-password":
            user = session.exec(select(User).where(
                (User.email == args.who.lower()) | (User.username == args.who))).first()
            if not user:
                sys.exit("No such user.")
            password = secrets.token_urlsafe(9)
            user.hashed_password = hash_password(password)
            session.add(user)
            session.commit()
            print(f"New password for {user.username}: {password}")


if __name__ == "__main__":
    main()
