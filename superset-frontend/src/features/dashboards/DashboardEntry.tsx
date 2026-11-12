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
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '@apache-superset/core/translation';
import { Loading, Popover, Typography } from '@superset-ui/core/components';
import { prefetchDashboard } from 'src/hooks/apiResources/dashboards';
import { Dashboard } from 'src/views/CRUD/types';

type Preview = NonNullable<Awaited<ReturnType<typeof prefetchDashboard>>>;

export default function DashboardEntry({
  dashboard,
  children,
  disabled = false,
}: {
  dashboard: Pick<Dashboard, 'id' | 'url' | 'dashboard_title'>;
  children?: ReactNode;
  disabled?: boolean;
}) {
  const [preview, setPreview] = useState<Preview>();
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const mounted = useRef(true);
  const intent = useRef<AbortController>();
  const cancel = () => {
    clearTimeout(timer.current);
    intent.current?.abort();
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancel();
    };
  }, []);
  const prepare = () => {
    cancel();
    const controller = new AbortController();
    intent.current = controller;
    timer.current = setTimeout(() => {
      setFailed(false);
      const identifier =
        dashboard.url.split('/').filter(Boolean).pop() || dashboard.id;
      prefetchDashboard(identifier, controller.signal)
        .then(result => {
          if (mounted.current && result) setPreview(result);
        })
        // A failed optional prefetch is retried through normal navigation.
        .catch(() => {
          if (mounted.current) setFailed(true);
        });
      import(/* webpackChunkName: "Dashboard" */ 'src/pages/Dashboard').catch(
        () => undefined,
      );
    }, 200);
  };
  if (disabled) return <>{children ?? dashboard.dashboard_title}</>;
  return (
    <Popover
      title={t('Dashboard overview')}
      trigger={['hover', 'focus']}
      mouseEnterDelay={0.4}
      content={
        preview ? (
          <div style={{ maxWidth: 360 }}>
            <Typography.Text type="secondary">
              {t('%s charts · configuration preview', preview.charts.length)}
            </Typography.Text>
            <ul>
              {preview.charts.slice(0, 8).map(chart => (
                <li key={chart.id}>{chart.slice_name}</li>
              ))}
            </ul>
          </div>
        ) : failed ? (
          t('Preview unavailable. Open dashboard to retry.')
        ) : (
          <Loading position="inline" size="s" />
        )
      }
    >
      <Link
        to={dashboard.url}
        onClick={event => event.stopPropagation()}
        title={dashboard.dashboard_title}
        onMouseEnter={prepare}
        onMouseLeave={cancel}
        onFocus={prepare}
        onBlur={cancel}
      >
        {children ?? dashboard.dashboard_title}
      </Link>
    </Popover>
  );
}
