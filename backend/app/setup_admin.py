"""
CLI utility to securely create the initial Administrator account (or additional accounts).
Usage: python -m app.setup_admin
"""
from __future__ import annotations

import getpass
import sys

from app.auth_store import ROLES, create_user, init_auth_db


def main() -> int:
    init_auth_db()
    print("=== DermalPerio Secure Account Setup ===")
    username = input("Username: ").strip()
    full_name = input("Full name: ").strip()
    print("Roles:", ", ".join(ROLES))
    role = input("Role [Administrator]: ").strip() or "Administrator"
    pw = getpass.getpass("Password (min 12 chars): ")
    pw2 = getpass.getpass("Confirm password: ")
    if pw != pw2:
        print("Error: Passwords do not match.", file=sys.stderr)
        return 1
    mfa_ans = input("Enable TOTP MFA? (y/N): ").strip().lower() == "y"
    try:
        user = create_user(username=username, full_name=full_name, role=role, password=pw, enable_mfa=mfa_ans)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    print(f"Created {user['role']} user {user['username']} (ID: {user['id']}).")
    if user.get("totpSecret"):
        print("TOTP Secret (store in authenticator app; shown once):", user["totpSecret"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
