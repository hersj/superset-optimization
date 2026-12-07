# Licensed to the Apache Software Foundation (ASF) under one
# or more contributor license agreements.  See the NOTICE file
# distributed with this work for additional information
# regarding copyright ownership.  The ASF licenses this file
# to you under the Apache License, Version 2.0 (the
# "License"); you may not use this file except in compliance
# with the License.  You may obtain a copy of the License at
#
#   http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing,
# software distributed under the License is distributed on an
# "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
# KIND, either express or implied.  See the License for the
# specific language governing permissions and limitations
# under the License.
"""add dataset-scoped personal pivot template library

Revision ID: e7a9c1b3d4f2
Revises: 52a7fd01eb46
"""

import json

import sqlalchemy as sa
from alembic import op

revision = "e7a9c1b3d4f2"
down_revision = "52a7fd01eb46"

MAX_SLOTS = 10


def _merge_templates(
    existing: list[dict], incoming: list[dict]
) -> list[dict]:
    """Merge templates from another dashboard of the same dataset without overwriting slots."""
    by_slot = {
        item["slot"]: item
        for item in existing
        if isinstance(item, dict) and isinstance(item.get("slot"), int)
    }
    for item in incoming:
        if not isinstance(item, dict):
            continue
        slot = item.get("slot")
        if isinstance(slot, int) and 1 <= slot <= MAX_SLOTS and slot not in by_slot:
            by_slot[slot] = item
            continue
        for candidate in range(1, MAX_SLOTS + 1):
            if candidate not in by_slot:
                by_slot[candidate] = {**item, "slot": candidate}
                break
    return [by_slot[slot] for slot in sorted(by_slot)]


def upgrade() -> None:
    op.create_table(
        "user_dataset_pivot_templates",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("ab_user.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("datasource_id", sa.Integer(), nullable=False),
        sa.Column("templates_json", sa.Text(), nullable=False),
        sa.Column("created_on", sa.DateTime(), nullable=True),
        sa.Column("changed_on", sa.DateTime(), nullable=True),
        sa.Column(
            "created_by_fk", sa.Integer(), sa.ForeignKey("ab_user.id"), nullable=True
        ),
        sa.Column(
            "changed_by_fk", sa.Integer(), sa.ForeignKey("ab_user.id"), nullable=True
        ),
        sa.UniqueConstraint(
            "user_id",
            "datasource_id",
            name="uq_user_dataset_pivot_template_scope",
        ),
    )
    op.create_index(
        "ix_user_dataset_pivot_templates_datasource_id",
        "user_dataset_pivot_templates",
        ["datasource_id"],
    )

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not {
        "dashboard_pivot_layouts",
        "dashboard_slices",
        "slices",
    }.issubset(set(inspector.get_table_names())):
        return

    rows = bind.execute(
        sa.text(
            "SELECT user_id, dashboard_id, layout_json, created_on, changed_on "
            "FROM dashboard_pivot_layouts ORDER BY dashboard_id, user_id"
        )
    ).fetchall()

    ds_cache: dict[int, list[int]] = {}
    merged: dict[tuple[int, int], tuple[list[dict], object, object]] = {}
    for user_id, dashboard_id, layout_json, created_on, changed_on in rows:
        try:
            data = json.loads(layout_json or "{}")
        except (TypeError, ValueError):
            continue
        if not isinstance(data, dict):
            continue
        if data.get("version") in (2, 3):
            templates = data.get("templates") or []
        elif data.get("ordered_metric_ids") is not None:
            templates = [
                {
                    "slot": 1,
                    "name": "原看板共享布局",
                    "is_default": False,
                    "layout": data,
                }
            ]
        else:
            templates = []
        if not templates:
            continue

        if dashboard_id not in ds_cache:
            ds_rows = bind.execute(
                sa.text(
                    "SELECT DISTINCT s.datasource_id "
                    "FROM dashboard_slices ds "
                    "JOIN slices s ON s.id = ds.slice_id "
                    "WHERE ds.dashboard_id = :dashboard_id "
                    "  AND s.viz_type IN ('pivot_table_v2', 'antv_s2_pivot') "
                    "  AND s.datasource_id IS NOT NULL"
                ),
                {"dashboard_id": dashboard_id},
            ).fetchall()
            ds_cache[dashboard_id] = [int(r[0]) for r in ds_rows]

        ds_ids = ds_cache[dashboard_id]
        if len(ds_ids) != 1:
            continue
        key = (int(user_id), ds_ids[0])
        if key in merged:
            prev_tpls, prev_created, prev_changed = merged[key]
            merged[key] = (
                _merge_templates(prev_tpls, templates),
                prev_created or created_on,
                changed_on or prev_changed,
            )
        else:
            merged[key] = (templates, created_on, changed_on)

    target_table = sa.table(
        "user_dataset_pivot_templates",
        sa.column("user_id", sa.Integer),
        sa.column("datasource_id", sa.Integer),
        sa.column("templates_json", sa.Text),
        sa.column("created_on", sa.DateTime),
        sa.column("changed_on", sa.DateTime),
    )
    for (user_id, datasource_id), (templates, created_on, changed_on) in merged.items():
        bind.execute(
            target_table.insert().values(
                user_id=user_id,
                datasource_id=datasource_id,
                templates_json=json.dumps(templates),
                created_on=created_on,
                changed_on=changed_on,
            )
        )


def downgrade() -> None:
    op.drop_index(
        "ix_user_dataset_pivot_templates_datasource_id",
        table_name="user_dataset_pivot_templates",
    )
    op.drop_table("user_dataset_pivot_templates")
