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
import { useCallback, useEffect, useState } from 'react';
import { SupersetClient } from '@superset-ui/core';
import { t } from '@apache-superset/core/translation';
import rison from 'rison';
import { Dashboard } from 'src/views/CRUD/types';
import type { ListViewFilterValue } from 'src/components/ListView/types';

export type PinnedDashboard = Pick<
  Dashboard,
  'id' | 'url' | 'dashboard_title' | 'published'
>;

const endpoint = '/api/v1/dashboard/pins';
const EMPTY_FILTERS: ListViewFilterValue[] = [];

export default function useDashboardPins(
  userId: string | number | undefined,
  onError: (message: string) => void,
  filters: ListViewFilterValue[] = EMPTY_FILTERS,
) {
  const [pins, setPins] = useState<PinnedDashboard[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [matchingIds, setMatchingIds] = useState<number[]>();
  const [filtering, setFiltering] = useState(false);
  const [filterFailed, setFilterFailed] = useState(false);
  useEffect(() => {
    let active = true;
    /* eslint-disable react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- Clear the previous account before loading another account's shortcuts. */
    setPins([]);
    setFailed(false);
    /* eslint-enable react-you-might-not-need-an-effect/no-adjust-state-on-prop-change */
    if (!userId) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    SupersetClient.get({ endpoint })
      .then(async ({ json }) => {
        const ids: number[] = [...json.result];
        if (!ids.length) return [];
        // The normal list endpoint applies access checks, including revoked/deleted pins.
        const { json: dashboards } = await SupersetClient.get({
          endpoint: `/api/v1/dashboard/?q=${rison.encode({
            filters: [{ col: 'id', opr: 'in', value: ids }],
            select_columns: ['id', 'url', 'dashboard_title', 'published'],
            page_size: 100,
          })}`,
        });
        const available = new Map<number, PinnedDashboard>(
          dashboards.result.map((dashboard: PinnedDashboard) => [
            dashboard.id,
            dashboard,
          ]),
        );
        return ids.flatMap(id => available.get(id) ?? []);
      })
      .then(result => {
        if (active) setPins(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, revision]);

  /* eslint-disable react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- Reset request state when server-side filters change. */
  useEffect(() => {
    let active = true;
    if (!filters.length || !pins.length) {
      setMatchingIds(undefined);
      setFiltering(false);
      setFilterFailed(false);
      return undefined;
    }
    setFiltering(true);
    setFilterFailed(false);
    SupersetClient.get({
      endpoint: `/api/v1/dashboard/?q=${rison.encode({
        filters: [
          { col: 'id', opr: 'in', value: pins.map(pin => pin.id) },
          ...filters
            .filter(
              ({ value }) =>
                value !== '' && value !== null && value !== undefined,
            )
            .map(({ id, operator, value }) => ({
              col: id,
              opr: operator,
              value:
                value && typeof value === 'object' && 'value' in value
                  ? value.value
                  : value,
            })),
        ],
        select_columns: ['id'],
        page_size: 100,
      })}`,
    })
      .then(({ json }) => {
        if (active)
          setMatchingIds(
            json.result.map((dashboard: { id: number }) => dashboard.id),
          );
      })
      .catch(() => {
        if (active) setFilterFailed(true);
      })
      .finally(() => {
        if (active) setFiltering(false);
      });
    return () => {
      active = false;
    };
  }, [pins, filters]);
  /* eslint-enable react-you-might-not-need-an-effect/no-adjust-state-on-prop-change */

  const savePins = useCallback(
    async (next: PinnedDashboard[]) => {
      setSaving(true);
      try {
        await SupersetClient.put({
          endpoint,
          jsonPayload: { ids: next.map(dashboard => dashboard.id) },
        });
        setPins(next);
      } catch {
        onError(t('Unable to save pinned dashboards. Please try again.'));
      } finally {
        setSaving(false);
      }
    },
    [onError],
  );
  const togglePin = useCallback(
    (dashboard: PinnedDashboard) =>
      savePins(
        pins.some(pin => pin.id === dashboard.id)
          ? pins.filter(pin => pin.id !== dashboard.id)
          : [...pins, dashboard],
      ),
    [pins, savePins],
  );
  return {
    pins,
    visiblePins: matchingIds
      ? pins.filter(pin => matchingIds.includes(pin.id))
      : pins,
    loading: loading || filtering,
    saving,
    failed: failed || filterFailed,
    savePins,
    togglePin,
    retry: () => setRevision(value => value + 1),
  };
}
