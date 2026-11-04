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
import { Button, Flex } from '@superset-ui/core/components';
import type { PivotTotals } from '../../../../plugins/plugin-chart-pivot-table/src/types';

export default function PivotTotalsControl({
  value,
  onChange,
}: {
  value: PivotTotals;
  onChange: (totals: PivotTotals) => void;
}) {
  const options: { key: 'rowSubTotals' | 'colTotals'; label: string }[] = [
    { key: 'rowSubTotals', label: t('行小计') },
    { key: 'colTotals', label: t('列总计') },
  ];

  return (
    <Flex gap={4} style={{ marginRight: 4, flexShrink: 0 }}>
      {options.map(({ key, label }) => (
        <Button
          key={key}
          buttonSize="small"
          buttonStyle={value[key] ? 'primary' : 'secondary'}
          aria-label={label}
          aria-pressed={value[key]}
          onClick={() => onChange({ ...value, [key]: !value[key] })}
        >
          {label} {value[key] ? t('已开') : t('已关')}
        </Button>
      ))}
    </Flex>
  );
}
