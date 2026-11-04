from types import SimpleNamespace

import pytest
from marshmallow import ValidationError

from superset.commands.dashboard.exceptions import DashboardAccessDeniedError


def test_dashboard_pivot_layout_is_scoped_to_current_user(mocker):
    from superset.commands.dashboard.chart_layouts import DashboardPivotLayoutCommand

    mocker.patch(
        "superset.commands.dashboard.chart_layouts.DashboardDAO.get_by_id_or_slug",
        return_value=SimpleNamespace(id=44),
    )
    mocker.patch(
        "superset.commands.dashboard.chart_layouts.get_user_id", return_value=7
    )
    find = mocker.patch(
        "superset.commands.dashboard.chart_layouts.DashboardPivotLayoutDAO.find",
        return_value=SimpleNamespace(
            layout_json='{"version":1,"ordered_metric_ids":["sales"],"hidden_metric_ids":[]}'
        ),
    )

    assert DashboardPivotLayoutCommand(44).run()["ordered_metric_ids"] == ["sales"]
    find.assert_called_once_with(7, 44)


def test_dashboard_pivot_layout_denies_anonymous_user(mocker):
    from superset.commands.dashboard.chart_layouts import DashboardPivotLayoutCommand

    mocker.patch(
        "superset.commands.dashboard.chart_layouts.DashboardDAO.get_by_id_or_slug",
        return_value=SimpleNamespace(id=44),
    )
    mocker.patch(
        "superset.commands.dashboard.chart_layouts.get_user_id", return_value=None
    )
    find = mocker.patch(
        "superset.commands.dashboard.chart_layouts.DashboardPivotLayoutDAO.find"
    )

    with pytest.raises(DashboardAccessDeniedError):
        DashboardPivotLayoutCommand(44).run()
    find.assert_not_called()


def test_dashboard_pivot_layout_validates_freeze_count_and_read_permission():
    from superset.dashboards.api import DashboardRestApi
    from superset.dashboards.schemas import DashboardChartLayoutSchema

    assert "pivot_layout" in DashboardRestApi.include_route_methods
    assert DashboardRestApi.pivot_layout._permission_name == "read"
    with pytest.raises(ValidationError):
        DashboardChartLayoutSchema().load(
            {
                "version": 1,
                "ordered_metric_ids": ["sales"],
                "hidden_metric_ids": [],
                "frozen_column_count": 2001,
            }
        )


@pytest.fixture
def shared_library(mocker):
    import copy

    from superset.commands.dashboard.chart_layouts import DashboardPivotLayoutCommand
    from superset.utils import json

    old = {
        "version": 1,
        "ordered_metric_ids": ["sales", "profit"],
        "hidden_metric_ids": [],
    }
    state = {
        "version": 2,
        "templates": [{"slot": 1, "name": "A", "layout": old, "is_default": False}],
        "defaults": {
            "808": copy.deepcopy(old),
            "809": copy.deepcopy(old),
            "810": copy.deepcopy(old),
        },
        "selections": {"808": 1, "809": None, "810": "system-default"},
        "legacy_layout": None,
    }
    command = DashboardPivotLayoutCommand(86)
    mocker.patch.object(command, "scope", return_value=(7, 86))
    query = mocker.patch("superset.extensions.db.session.query").return_value
    locked = (
        query.options.return_value.filter_by.return_value.with_for_update.return_value
    )
    locked.one_or_none.side_effect = lambda: SimpleNamespace(
        layout_json=json.dumps(state)
    )
    mocker.patch(
        "superset.commands.dashboard.chart_layouts.DashboardPivotLayoutDAO.find",
        side_effect=lambda *args: SimpleNamespace(layout_json=json.dumps(state)),
    )

    def store(user, board, library):
        state.clear()
        state.update(copy.deepcopy(library))

    mocker.patch(
        "superset.commands.dashboard.chart_layouts.DashboardPivotLayoutDAO.upsert",
        side_effect=store,
    )
    return command, state


def test_shared_template_save_updates_only_bound_charts_and_survives_reload(
    shared_library,
):
    command, state = shared_library
    new = {
        "version": 1,
        "ordered_metric_ids": ["profit", "sales"],
        "hidden_metric_ids": ["sales"],
    }
    command.edit_library.__wrapped__(
        command, {"action": "save", "slot": 1, "template": {"name": "A", "layout": new}}
    )
    assert state["defaults"]["808"] == new
    assert state["defaults"]["809"]["ordered_metric_ids"] == ["sales", "profit"]
    assert state["defaults"]["810"]["ordered_metric_ids"] == ["sales", "profit"]
    assert command.get_library()["defaults"]["808"] == new


def test_delete_keeps_layout_but_detaches_identity_before_reusing_slot(shared_library):
    import copy

    command, state = shared_library
    old = copy.deepcopy(state["defaults"]["808"])
    command.edit_library.__wrapped__(command, {"action": "delete", "slot": 1})
    assert state["selections"]["808"] is None
    assert state["defaults"]["808"] == old
    new = {
        "version": 1,
        "ordered_metric_ids": ["profit", "sales"],
        "hidden_metric_ids": [],
    }
    command.edit_library.__wrapped__(
        command, {"action": "save", "slot": 1, "template": {"name": "B", "layout": new}}
    )
    assert state["defaults"]["808"] == old


def test_save_persists_recovered_legacy_identity_before_template_changes(
    shared_library,
):
    command, state = shared_library
    state["defaults"] = {"808": state["defaults"]["808"]}
    state.pop("selections")
    assert command.get_library()["selections"] == {"808": 1}
    new = {
        "version": 1,
        "ordered_metric_ids": ["profit", "sales"],
        "hidden_metric_ids": [],
    }
    command.edit_library.__wrapped__(
        command, {"action": "save", "slot": 1, "template": {"name": "A", "layout": new}}
    )
    assert state["selections"]["808"] == 1
    assert state["defaults"]["808"] == new
