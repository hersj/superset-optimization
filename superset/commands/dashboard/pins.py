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
from uuid import NAMESPACE_URL, UUID, uuid5

from superset.commands.dashboard.exceptions import DashboardAccessDeniedError
from superset.daos.key_value import KeyValueDAO
from superset.key_value.types import JsonKeyValueCodec, KeyValueResource
from superset.utils.core import get_user_id
from superset.utils.decorators import transaction


class DashboardPinsCommand:
    """Store ordered IDs for the current viewer, without changing dashboard access."""

    @staticmethod
    def key() -> UUID:
        user_id = get_user_id()
        if user_id is None:
            raise DashboardAccessDeniedError()
        return uuid5(NAMESPACE_URL, f"superset:dashboard-pins:{user_id}")

    def run(self) -> list[int]:
        return (
            KeyValueDAO.get_value(KeyValueResource.APP, self.key(), JsonKeyValueCodec())
            or []
        )

    @transaction()
    def put(self, payload: object) -> list[int]:
        key = self.key()
        if (
            not isinstance(payload, dict)
            or set(payload) != {"ids"}
            or not isinstance(ids := payload["ids"], list)
            or len(ids) > 100
            or any(type(item) is not int or item <= 0 for item in ids)
            or len(set(ids)) != len(ids)
        ):
            raise ValueError("Expected up to 100 distinct positive dashboard IDs")
        # Details are always resolved through the dashboard list's access filters.
        KeyValueDAO.upsert_entry(KeyValueResource.APP, ids, JsonKeyValueCodec(), key)
        return ids
