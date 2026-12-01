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
import { render, fireEvent } from '@testing-library/react';
import { ThemeProvider, supersetTheme } from '@apache-superset/core/theme';
import {
  getTimeFormatter,
  TimeGranularity,
} from '@superset-ui/core';
import PivotTableChart from '../src/PivotTableChart';
import { MetricsLayoutEnum } from '../src/types';

test('cross-filtering a temporal pivot row emits an ISO calendar date and grain instead of epoch ms', () => {
  const setDataMask = jest.fn();
  const epochMs = Date.UTC(2026, 10, 1);
  const expectedIso = getTimeFormatter(undefined, TimeGranularity.DAY)(epochMs);

  const { container } = render(
    <ThemeProvider theme={supersetTheme}>
      <PivotTableChart
        width={600}
        height={400}
        data={[{ biz_day: epochMs, department_label: 'A', sales: 120 }]}
        groupbyRows={['biz_day']}
        groupbyColumns={[]}
        metrics={['sales']}
        tableRenderer="Table With Subtotal"
        colOrder="key_a_to_z"
        rowOrder="key_a_to_z"
        aggregateFunction="Sum"
        transposePivot={false}
        combineMetric={false}
        rowSubtotalPosition={false}
        colSubtotalPosition={false}
        colTotals={false}
        colSubTotals={false}
        rowTotals={false}
        rowSubTotals={false}
        valueFormat="SMART_NUMBER"
        currencyFormat={{}}
        metricsLayout={MetricsLayoutEnum.COLUMNS}
        vizType="pivot_table_v2"
        setDataMask={setDataMask}
        emitCrossFilters
        selectedFilters={{}}
        verboseMap={{}}
        columnFormats={{}}
        currencyFormats={{}}
        metricColorFormatters={[]}
        dateFormatters={{
          biz_day: value =>
            getTimeFormatter(undefined, TimeGranularity.MONTH)(Number(value)),
        }}
        timeGrainSqla={TimeGranularity.MONTH}
        allowRenderHtml={false}
        metricAggregateFunctions={{}}
        metricRatioComponents={{}}
        pivotNumberFormatRules={[]}
        dimensionLabelOverrides={{}}
      />
    </ThemeProvider>,
  );

  const dateHeader = container.querySelector('tbody th.pvtRowLabel');
  expect(dateHeader).not.toBeNull();
  fireEvent.click(dateHeader!);

  expect(setDataMask).toHaveBeenCalledTimes(1);
  const arg = setDataMask.mock.calls[0][0];
  expect(arg.extraFormData.filters).toEqual([
    {
      col: 'biz_day',
      op: 'IN',
      val: [expectedIso],
      grain: TimeGranularity.MONTH,
    },
  ]);
});
