/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import { utils, writeFile } from 'xlsx';

export default function exportPivotExcel(
  tableSelector: string,
  fileName: string,
) {
  const table = document.querySelector(tableSelector);
  const canvas = document.querySelector(
    tableSelector.replace(' .pvtTable', ' [data-pivot-s2]'),
  );
  const detail: { data?: (string | number | null)[][] } = {};
  canvas?.dispatchEvent(new CustomEvent('superset:pivot-export', { detail }));
  const workbook = detail.data ? utils.book_new() : utils.table_to_book(table);
  if (detail.data)
    utils.book_append_sheet(
      workbook,
      utils.aoa_to_sheet(detail.data),
      'Sheet1',
    );
  writeFile(workbook, `${fileName}.xlsx`);
}
