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
import { buildQueryContext, QueryFormData } from '@superset-ui/core';
import { GenericDataType } from '@apache-superset/core/common';
import {
  getConfiguredCalendarStartDate,
  getProfitDataEndDate,
} from './profitDateRanges';

/** Query one business-date scalar through the normal dataset/RLS path. */
export default function buildQuery(formData: QueryFormData) {
  const [column] = formData.groupby || [];
  const cap = getProfitDataEndDate(
    new Date(),
    formData.dataLagDays === 0 ? 0 : 2,
  );
  const end = new Date(`${cap}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const sourceRange = `${getConfiguredCalendarStartDate(formData.calendarStartDate)} : ${end.toISOString().slice(0, 10)}`;

  return buildQueryContext(
    {
      ...formData,
      // Selected periods and their dependent options must not constrain discovery.
      extra_form_data: {},
      time_range: 'No filter',
      time_compare: [],
      custom_form_data: {},
    },
    baseQuery =>
      typeof column === 'string'
        ? [
            {
              ...baseQuery,
              columns: [],
              granularity: column,
              time_range: sourceRange,
              metrics: [
                {
                  expressionType: 'SIMPLE',
                  aggregate: 'MAX',
                  column: {
                    column_name: column,
                    type_generic: GenericDataType.Temporal,
                  },
                  hasCustomLabel: true,
                  label: 'latest_date',
                },
              ],
              filters: [
                ...(baseQuery.filters || []),
                {
                  col: column,
                  op: 'TEMPORAL_RANGE',
                  val: sourceRange,
                },
              ],
              orderby: [],
              is_timeseries: false,
              row_limit: 1,
              time_offsets: [],
              post_processing: [],
            },
          ]
        : [],
  );
}
