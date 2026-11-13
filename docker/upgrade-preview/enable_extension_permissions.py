# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements. See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership. The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License. You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied. See the License for the
# specific language governing permissions and limitations
# under the License.

"""Add extension read access without resynchronizing existing role permissions."""

import argparse

from superset.app import create_app
from superset.utils import json

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--apply", action="store_true")
parser.add_argument(
    "--database",
    choices=("superset_upgrade_610_20261112", "superset_610_20261112"),
    required=True,
)
args = parser.parse_args()
app = create_app()

with app.app_context():
    from superset import db, security_manager

    assert db.engine.url.database == args.database
    assert app.config["FEATURE_FLAGS"]["ENABLE_EXTENSIONS"]
    expected = ("can_get_list", "can_get", "can_content", "can_info")
    permissions = [
        security_manager.find_permission_view_menu(name, "ExtensionsRestApi")
        for name in expected
    ]
    missing_definitions = permissions.count(None)
    if args.apply:
        permissions = [
            permission
            or security_manager.add_permission_view_menu(name, "ExtensionsRestApi")
            for name, permission in zip(expected, permissions, strict=True)
        ]
    roles = [
        role
        for role in security_manager.get_all_roles()
        if role.name != "Public"
        and (
            role.name == "Admin"
            or any(
                pvm.permission.name == "can_read"
                and pvm.view_menu.name in {"Dashboard", "Chart"}
                for pvm in role.permissions
            )
        )
    ]
    missing = [
        (role, permission)
        for role in roles
        for permission in permissions
        if permission not in role.permissions
    ]
    if args.apply:
        for role, permission in missing:
            role.permissions.append(permission)
        db.session.commit()
        db.session.expire_all()
        assert all(
            permission in role.permissions
            for role in roles
            for permission in permissions
        )
    print(
        "EXTENSION_GRANTS "
        + json.dumps(
            {
                "apply": args.apply,
                "roles": len(roles),
                "missing_before": len(missing),
                "permission_definitions_missing": missing_definitions,
            }
        )
    )
