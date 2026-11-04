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
import { t } from '@apache-superset/core/translation';
import { ensureIsArray, type QueryFormData } from '@superset-ui/core';
import { Button, Flex, Tooltip } from '@superset-ui/core/components';
import {
  MetricsLayoutEnum,
  type PivotTotals,
} from '../../../../plugins/plugin-chart-pivot-table/src/types';

export default function PivotTotalsControl({
  value,
  onChange,
  formData,
}: {
  value: PivotTotals;
  onChange: (totals: PivotTotals) => void;
  formData: QueryFormData;
}) {
  const rowLevels =
    ensureIsArray(
      formData.transposePivot ? formData.groupbyColumns : formData.groupbyRows,
    ).length + Number(formData.metricsLayout === MetricsLayoutEnum.ROWS);
  const options: { key: 'rowSubTotals' | 'colTotals'; label: string }[] = [
    { key: 'rowSubTotals', label: t('行小计') },
    { key: 'colTotals', label: t('列总计') },
  ];

  return (
    <Flex gap={4} style={{ marginRight: 4, flexShrink: 0 }}>
      {options.map(({ key, label }) => {
        const disabled = key === 'rowSubTotals' && rowLevels < 2;
        const checked = !disabled && value[key];
        return (
          <Tooltip
            key={key}
            title={disabled ? t('至少需要两层行分组才有行小计') : undefined}
          >
            <span>
              <Button
                buttonSize="small"
                buttonStyle={checked ? 'primary' : 'secondary'}
                disabled={disabled}
                aria-label={label}
                aria-pressed={checked}
                onClick={() => onChange({ ...value, [key]: !value[key] })}
              >
                {label}{' '}
                {disabled ? t('不适用') : checked ? t('已开') : t('已关')}
              </Button>
            </span>
          </Tooltip>
        );
      })}
    </Flex>
  );
}
