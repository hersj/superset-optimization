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
import json
from inspect import unwrap
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from flask import current_app, g, session
from flask_appbuilder.const import (
    AUTH_DB,
    AUTH_LDAP,
    AUTH_OAUTH,
    AUTH_SAML,
)

from superset.views.base import (
    cached_common_bootstrap_data,
    get_spa_template_context,
    get_theme_bootstrap_data,
    menu_data,
)


@pytest.fixture(autouse=True)
def mock_user() -> None:
    g.user = MagicMock()


def _get_bootstrap(user_id: int = 1) -> dict[str, Any]:
    with patch("superset.views.base.menu_data", return_value={}):
        return cached_common_bootstrap_data(user_id=user_id, locale=None)


def test_menu_locale_defaults_to_configured_babel_locale(
    app_context: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The SPA menu must follow the configured locale before users choose one."""
    from flask import current_app

    monkeypatch.setitem(current_app.config, "BABEL_DEFAULT_LOCALE", "zh")
    with current_app.test_request_context():
        session.clear()
        payload = menu_data(g.user)

    assert payload["navbar_right"]["locale"] == "zh"


@pytest.mark.parametrize("logo_source", ["menu", "theme"])
def test_default_logo_returns_to_dashboard_list(
    app_context: None,
    monkeypatch: pytest.MonkeyPatch,
    logo_source: str,
) -> None:
    """Logo navigation must not enter the permission-restricted activity page."""
    from flask import current_app

    monkeypatch.setitem(current_app.config, "LOGO_TARGET_PATH", None)
    monkeypatch.setitem(current_app.config, "ENABLE_UI_THEME_ADMINISTRATION", False)
    with current_app.test_request_context():
        if logo_source == "menu":
            target = menu_data(g.user)["brand"]["path"]
        else:
            themes = get_theme_bootstrap_data()["theme"]
            target = themes["default"]["token"]["brandLogoHref"]
            assert themes["dark"]["token"]["brandLogoHref"] == "/dashboard/list/"

    assert target == "/dashboard/list/"


@pytest.mark.parametrize(
    "target", ["/superset/dashboard/54/", "https://portal.example.com"]
)
def test_menu_logo_preserves_configured_destination(
    app_context: None,
    monkeypatch: pytest.MonkeyPatch,
    target: str,
) -> None:
    """An explicitly configured legacy logo target retains precedence."""
    from flask import current_app

    monkeypatch.setitem(current_app.config, "LOGO_TARGET_PATH", target)
    with current_app.test_request_context():
        assert menu_data(g.user)["brand"]["path"] == target


def test_bootstrap_saml_providers(app_context: None) -> None:
    """SAML providers are included in bootstrap data."""
    from flask import current_app

    current_app.config["AUTH_TYPE"] = AUTH_SAML
    current_app.config["AUTH_USER_REGISTRATION"] = False
    current_app.config["SAML_PROVIDERS"] = [
        {"name": "okta", "icon": "fa-okta"},
        {"name": "entra_id", "icon": "fa-microsoft"},
    ]

    payload = _get_bootstrap()

    assert payload["conf"]["AUTH_TYPE"] == AUTH_SAML
    providers = payload["conf"]["AUTH_PROVIDERS"]
    assert len(providers) == 2
    assert providers[0] == {"name": "okta", "icon": "fa-okta"}
    assert providers[1] == {"name": "entra_id", "icon": "fa-microsoft"}


def test_bootstrap_saml_provider_default_icon(app_context: None) -> None:
    """SAML providers without an icon get a default icon."""
    from flask import current_app

    current_app.config["AUTH_TYPE"] = AUTH_SAML
    current_app.config["AUTH_USER_REGISTRATION"] = False
    current_app.config["SAML_PROVIDERS"] = [
        {"name": "onelogin"},
    ]

    payload = _get_bootstrap()

    providers = payload["conf"]["AUTH_PROVIDERS"]
    assert providers[0] == {"name": "onelogin", "icon": "fa-sign-in"}


def test_bootstrap_oauth_providers(app_context: None) -> None:
    """OAuth providers are included in bootstrap data."""
    from flask import current_app

    current_app.config["AUTH_TYPE"] = AUTH_OAUTH
    current_app.config["AUTH_USER_REGISTRATION"] = False
    current_app.config["OAUTH_PROVIDERS"] = [
        {"name": "github", "icon": "fa-github"},
    ]

    payload = _get_bootstrap()

    assert payload["conf"]["AUTH_TYPE"] == AUTH_OAUTH
    providers = payload["conf"]["AUTH_PROVIDERS"]
    assert len(providers) == 1
    assert providers[0] == {"name": "github", "icon": "fa-github"}


@pytest.mark.parametrize(
    "auth_type",
    [AUTH_OAUTH, AUTH_SAML],
)
def test_recaptcha_not_shown_for_federated_auth(
    app_context: None,
    auth_type: int,
) -> None:
    """Recaptcha should not be shown for OAuth or SAML auth types."""
    from flask import current_app

    current_app.config["AUTH_TYPE"] = auth_type
    current_app.config["AUTH_USER_REGISTRATION"] = True
    current_app.config["AUTH_USER_REGISTRATION_ROLE"] = "Public"
    current_app.config.pop("RECAPTCHA_PUBLIC_KEY", None)

    payload = _get_bootstrap()

    assert "RECAPTCHA_PUBLIC_KEY" not in payload["conf"]


@pytest.mark.parametrize(
    "auth_type",
    [AUTH_DB, AUTH_LDAP],
)
def test_recaptcha_shown_for_non_federated_auth(
    app_context: None,
    auth_type: int,
) -> None:
    """Recaptcha should be shown for DB and LDAP auth types when registration is on."""
    from flask import current_app

    current_app.config["AUTH_TYPE"] = auth_type
    current_app.config["AUTH_USER_REGISTRATION"] = True
    current_app.config["AUTH_USER_REGISTRATION_ROLE"] = "Public"
    current_app.config["RECAPTCHA_PUBLIC_KEY"] = "test-key"

    payload = _get_bootstrap()

    assert payload["conf"]["RECAPTCHA_PUBLIC_KEY"] == "test-key"


@pytest.mark.parametrize(
    ("locale", "expected"),
    [("zh", "/superset/language_pack/zh/?v=aabbccdd"), ("en", None)],
)
def test_language_pack_preload_matches_bootstrap(
    app_context: None,
    monkeypatch: pytest.MonkeyPatch,
    locale: str,
    expected: str | None,
) -> None:
    monkeypatch.setitem(current_app.config, "VERSION_SHA", "aabbccdd")
    with (
        current_app.test_request_context(),
        patch(
            "superset.views.base.get_spa_payload",
            return_value={"common": {"locale": locale}},
        ),
    ):
        context = get_spa_template_context()
    assert context["language_pack_url"] == expected
    assert json.loads(context["bootstrap_data"]).get("language_pack_url") == expected


@pytest.mark.parametrize("version", ["aabbccdd", "old", ""])
def test_only_current_language_pack_gets_long_private_cache(
    app_context: None, monkeypatch: pytest.MonkeyPatch, tmp_path: Path, version: str
) -> None:
    from superset.views.core import Superset

    monkeypatch.setitem(current_app.config, "VERSION_SHA", "aabbccdd")
    pack = tmp_path / "messages.json"
    pack.write_text('{"locale":"zh"}')
    with (
        current_app.test_request_context(query_string={"v": version}),
        patch("superset.views.core.safe_join", return_value=str(pack)),
    ):
        response = unwrap(Superset.language_pack)(None, "zh")
        try:
            assert response.status_code == 200
            if version == "aabbccdd":
                assert (
                    response.cache_control.private and response.cache_control.immutable
                )
                assert response.cache_control.max_age == 31536000
                assert "Cookie" in response.vary
            else:
                assert response.cache_control.no_store
        finally:
            response.close()


def test_full_dashboard_bootstrap_starts_authorized_definitions_early(
    app_context: None,
) -> None:
    from superset.views.core import Superset

    dashboard = MagicMock(
        id=85, slug="sales-trend", dashboard_title="Sales", published=True
    )
    view = MagicMock()
    with (
        current_app.test_request_context(),
        patch("superset.views.core.Dashboard.get", return_value=dashboard),
        patch("superset.views.core.security_manager.is_owner", return_value=False),
    ):
        unwrap(Superset.dashboard)(view, "sales-trend")
    dashboard.raise_for_access.assert_called_once()
    context = view.render_app_template.call_args.kwargs
    assert context["extra_bootstrap_data"] == {
        "dashboard": {"id": 85, "slug": "sales-trend"}
    }
    assert context["dashboard_charts_url"] == "/api/v1/dashboard/sales-trend/charts"
    assert context["dashboard_datasets_url"] == "/api/v1/dashboard/sales-trend/datasets"
