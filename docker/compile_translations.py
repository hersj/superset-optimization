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

import gettext
import io
import sys
from pathlib import Path

from babel.messages.mofile import write_mo
from babel.messages.pofile import read_po

root = Path(sys.argv[1])
if not root.is_dir():
    raise NotADirectoryError(root)

for source in sorted(root.rglob("*.po")):
    with source.open("rb") as stream:
        catalog = read_po(stream, locale=source.parent.parent.name)
    # Babel infers printf placeholders in these static percentage labels.
    for label in ("% calculation", "% of parent", "% of total"):
        message = catalog.get(label)
        if message is not None:
            message.flags.discard("python-format")
    errors = [
        (message.id, str(error))
        for message, issues in catalog.check()
        if not message.fuzzy
        for error in issues
    ]
    if errors:
        raise ValueError(f"{source}: {errors}")
    output = io.BytesIO()
    write_mo(output, catalog)
    compiled = gettext.GNUTranslations(io.BytesIO(output.getvalue()))
    for message in catalog:
        if (
            isinstance(message.id, str)
            and message.id
            and message.string
            and not message.fuzzy
        ):
            translated = (
                compiled.pgettext(message.context, message.id)
                if message.context
                else compiled.gettext(message.id)
            )
            assert translated == message.string
    destination = source.with_suffix(".mo")
    destination.write_bytes(output.getvalue())
    print(f"Compiled {destination}: {len(catalog)} messages")
