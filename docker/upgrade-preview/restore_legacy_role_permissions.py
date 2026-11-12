"""Restore the three existing sql_lab grants reset by 6.1 initialization."""

import argparse
import json

from superset.app import create_app

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--apply", action="store_true")
parser.add_argument(
    "--database",
    choices=(
        "superset_upgrade_610_20261112",
        "superset_610_rehearsal_20261112",
        "superset_610_20261112",
    ),
    default="superset_upgrade_610_20261112",
)
args = parser.parse_args()
app = create_app()

with app.app_context():
    from superset import security_manager
    from superset.extensions import db

    assert db.engine.url.database == args.database
    role = security_manager.find_role("sql_lab")
    assert role is not None
    expected = (
        ("can_copy_clipboard", "Superset"),
        ("can_export_data", "Superset"),
        ("can_read", "Theme"),
    )
    permissions = [
        security_manager.find_permission_view_menu(permission, view)
        for permission, view in expected
    ]
    assert all(permission is not None for permission in permissions)
    missing = [
        permission
        for permission in permissions
        if permission not in role.permissions
    ]
    if args.apply:
        role.permissions.extend(missing)
        db.session.commit()
        db.session.expire_all()
        assert all(permission in role.permissions for permission in permissions)
    print(
        "LEGACY_ROLE_PERMISSIONS="
        + json.dumps(
            {
                "apply": args.apply,
                "missing_before": len(missing),
                "expected": len(expected),
            }
        )
    )
