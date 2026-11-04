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
import { useEffect, useRef, useState, type ElementRef } from 'react';
import { uniqueId } from 'lodash';
import { t } from '@apache-superset/core/translation';
import {
  Button,
  Checkbox,
  Divider,
  Flex,
  Icons,
  Popover,
  Typography,
} from '@superset-ui/core/components';
import type { PivotTotals } from '../../../../plugins/plugin-chart-pivot-table/src/types';

export default function PivotTotalsControl({
  value,
  onChange,
}: {
  value: PivotTotals;
  onChange: (totals: PivotTotals) => void;
}) {
  const [open, setOpen] = useState(false);
  const [id] = useState(() => uniqueId('pivot-totals-'));
  const firstOption = useRef<ElementRef<typeof Checkbox>>(null);
  useEffect(() => {
    if (open) firstOption.current?.focus();
  }, [open]);
  const options: { key: keyof PivotTotals; label: string; note: string }[] = [
    { key: 'rowSubTotals', label: t('行小计'), note: t('分组的小计行') },
    { key: 'colSubTotals', label: t('列小计'), note: t('分组的小计列') },
    { key: 'rowTotals', label: t('行总计'), note: t('右侧的总计列') },
    { key: 'colTotals', label: t('列总计'), note: t('底部的总计行') },
  ];
  const enabled = options.filter(option => value[option.key]).length;
  const setAll = (checked: boolean) =>
    onChange({
      rowSubTotals: checked,
      colSubTotals: checked,
      rowTotals: checked,
      colTotals: checked,
    });

  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={setOpen}
      content={
        <Flex
          id={id}
          role="dialog"
          aria-label={t('小计与总计设置')}
          vertical
          gap="small"
          style={{ width: 230, maxWidth: 'calc(100vw - 48px)' }}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              setOpen(false);
              document.getElementById(`${id}-trigger`)?.focus();
            }
          }}
        >
          {options.map(({ key, label, note }) => (
            <Flex key={key} align="center" justify="space-between" gap="middle">
              <label htmlFor={`${id}-${key}`}>
                {label}
                <br />
                <Typography.Text type="secondary">{note}</Typography.Text>
              </label>
              <Checkbox
                ref={key === 'rowSubTotals' ? firstOption : undefined}
                id={`${id}-${key}`}
                aria-label={label}
                checked={value[key]}
                onChange={event =>
                  onChange({ ...value, [key]: event.target.checked })
                }
              />
            </Flex>
          ))}
          <Divider style={{ margin: 0 }} />
          <Flex justify="space-between">
            <Button buttonStyle="link" onClick={() => setAll(true)}>
              {t('全部开启')}
            </Button>
            <Button buttonStyle="link" onClick={() => setAll(false)}>
              {t('全部关闭')}
            </Button>
          </Flex>
        </Flex>
      }
    >
      <Button
        id={`${id}-trigger`}
        buttonSize="small"
        aria-label={t('小计/总计')}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        style={{ marginRight: 4 }}
      >
        <Icons.TableOutlined />
        {t('小计/总计')} {enabled}/4
        <Icons.DownOutlined />
      </Button>
    </Popover>
  );
}
