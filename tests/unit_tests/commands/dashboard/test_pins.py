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
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from superset.commands.dashboard.exceptions import DashboardAccessDeniedError
from superset.commands.dashboard.pins import DashboardPinsCommand
from superset.extensions import db
from superset.key_value.models import KeyValueEntry


@pytest.fixture
def isolated_store(mocker):
    engine = create_engine("sqlite://")
    KeyValueEntry.__table__.create(engine)
    session = sessionmaker(bind=engine)()
    mocker.patch.object(db, "session", session)
    user = mocker.patch("superset.commands.dashboard.pins.get_user_id", return_value=1)
    mocker.patch("superset.daos.key_value.get_user_id", return_value=None)
    yield session, user
    session.close()
    engine.dispose()


def test_order_roundtrip_account_isolation_and_clear(isolated_store):
    session, user = isolated_store
    command = DashboardPinsCommand()
    assert command.run() == []
    command.put({"ids": [93, 2, 7]})
    assert command.run() == [93, 2, 7]
    command.put({"ids": [7, 93, 2]})
    assert command.run() == [7, 93, 2]
    user.return_value = 2
    assert command.run() == []
    command.put({"ids": [8]})
    user.return_value = 1
    assert command.run() == [7, 93, 2]
    command.put({"ids": []})
    assert command.run() == []
    assert session.query(KeyValueEntry).count() == 2


@pytest.mark.parametrize(
    "payload",
    [
        None,
        [],
        {},
        {"ids": "1"},
        {"ids": [True]},
        {"ids": [0]},
        {"ids": [1, 1]},
        {"ids": ["1"]},
        {"ids": list(range(1, 102))},
        {"ids": [1], "user_id": 2},
    ],
)
def test_invalid_payload_preserves_saved_order(isolated_store, payload):
    command = DashboardPinsCommand()
    command.put({"ids": [2, 3]})
    with pytest.raises(ValueError, match="distinct positive dashboard IDs"):
        command.put(payload)
    assert command.run() == [2, 3]


def test_anonymous_user_cannot_read_or_write(isolated_store):
    _, user = isolated_store
    user.return_value = None
    command = DashboardPinsCommand()
    with pytest.raises(DashboardAccessDeniedError):
        command.run()
    with pytest.raises(DashboardAccessDeniedError):
        command.put({"ids": [2]})
