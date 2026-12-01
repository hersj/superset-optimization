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
import {
  createContext,
  lazy,
  FC,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Global } from '@emotion/react';
import { useHistory } from 'react-router-dom';
import { t } from '@apache-superset/core/translation';
import { useTheme } from '@apache-superset/core/theme';
import { useDispatch, useSelector } from 'react-redux';
import { createSelector } from '@reduxjs/toolkit';
import { useToasts } from 'src/components/MessageToasts/withToasts';
import { Loading } from '@superset-ui/core/components';
import { logging } from '@apache-superset/core/utils';
import {
  useDashboard,
  useDashboardCharts,
  useDashboardDatasets,
} from 'src/hooks/apiResources';
import {
  type ChartRowLimits,
  getChartRowLimits,
  setChartRowLimits,
} from 'src/dashboard/actions/chartRowLimits';
import {
  type ChartSorts,
  getChartSorts,
  setChartSorts,
  readPendingChartSorts,
  saveQueuedChartSort,
} from 'src/dashboard/actions/chartSorts';
import { readPersonalChartViewport } from 'src/dashboard/util/personalChartViewport';
import { hydrateDashboard } from 'src/dashboard/actions/hydrate';
import { setDatasources } from 'src/dashboard/actions/datasources';
import injectCustomCss from 'src/dashboard/util/injectCustomCss';
import {
  getAllActiveFilters,
  getRelevantDataMask,
} from 'src/dashboard/util/activeAllDashboardFilters';
import { getActiveFilters } from 'src/dashboard/util/activeDashboardFilters';
import { LocalStorageKeys, setItem } from 'src/utils/localStorageHelpers';
import { URL_PARAMS } from 'src/constants';
import { getUrlParam } from 'src/utils/urlUtils';
import { setDatasetsStatus } from 'src/dashboard/actions/dashboardState';
import {
  getDashboardChartTemplates,
  getPivotTemplateLibrary,
  setPivotTemplateLibrary,
  setDashboardPivotLayout,
  setPersonalChartTemplates,
} from 'src/dashboard/actions/personalChartLayout';
import {
  getFilterValue,
  getLastFilterValue,
  getPermalinkValue,
  saveLastFilterValue,
} from 'src/dashboard/components/nativeFilters/FilterBar/keyValue';
import DashboardContainer from 'src/dashboard/containers/Dashboard';
import CrudThemeProvider from 'src/components/CrudThemeProvider';
import type { DashboardChartStates } from 'src/dashboard/types/chartState';
import {
  readPendingFilterState,
  clearPendingFilterState,
  createFilterStateSaveQueue,
} from 'src/dashboard/util/pendingFilterState';

import getBootstrapData from 'src/utils/getBootstrapData';
import { nanoid } from 'nanoid';
import type { ActiveFilters } from '../types';
import { RootState } from '../types';
import {
  chartContextMenuStyles,
  filterCardPopoverStyle,
  focusStyle,
  headerStyles,
  chartHeaderStyles,
} from '../styles';
import SyncDashboardState, {
  getDashboardContextLocalStorage,
} from '../components/SyncDashboardState';
import { AutoRefreshProvider } from '../contexts/AutoRefreshContext';

export const DashboardPageIdContext = createContext('');

const DashboardBuilder = lazy(
  () =>
    import(
      /* webpackChunkName: "DashboardContainer" */
      /* webpackPreload: true */
      'src/dashboard/components/DashboardBuilder/DashboardBuilder'
    ),
);

type PageProps = {
  idOrSlug: string;
};

export const loadDashboardDataMask = async (id: number, userId?: number) => {
  const permalinkKey = getUrlParam(URL_PARAMS.permalinkKey);
  const nativeFilterKeyValue = getUrlParam(URL_PARAMS.nativeFiltersKey);
  const isOldRison = getUrlParam(URL_PARAMS.nativeFilters);

  const pending =
    userId && !permalinkKey && !isOldRison
      ? readPendingFilterState(userId, id, nativeFilterKeyValue)
      : undefined;
  let dataMask = nativeFilterKeyValue || {};
  let activeTabs: string[] | null | undefined;
  let chartStates: DashboardChartStates | null | undefined;
  let anchor: string | undefined;

  if (pending !== undefined) {
    dataMask = pending;
  } else if (permalinkKey) {
    const permalinkValue = await getPermalinkValue(permalinkKey);
    if (permalinkValue?.state) {
      ({ dataMask, activeTabs, anchor } = permalinkValue.state);
      chartStates = permalinkValue.state.chartStates as
        | DashboardChartStates
        | undefined;
    }
  } else if (nativeFilterKeyValue) {
    dataMask = await getFilterValue(id, nativeFilterKeyValue);
  } else if (!isOldRison) {
    dataMask = (await getLastFilterValue(id)) || {};
  }
  if (isOldRison) {
    dataMask = isOldRison;
  }

  return {
    dataMask,
    ...(pending !== undefined ? { hasPendingFilterState: true } : {}),
    activeTabs: activeTabs ?? null,
    chartStates: chartStates ?? null,
    anchor,
  };
};

export const serializeLastFilterState = (dataMask: unknown) =>
  JSON.stringify(dataMask ?? {});

export const shouldSaveLastFilterState = (
  dataMask: unknown,
  lastSavedDataMaskText: string | null | undefined,
) => serializeLastFilterState(dataMask) !== lastSavedDataMaskText;

// TODO: move to Dashboard.jsx when it's refactored to functional component
const selectRelevantDatamask = createSelector(
  (state: RootState) => state.dataMask, // the first argument accesses relevant data from global state
  dataMask => getRelevantDataMask(dataMask, 'ownState'), // the second parameter conducts the transformation
);

const selectChartConfiguration = (state: RootState) =>
  state.dashboardInfo.metadata?.chart_configuration;
const selectNativeFilters = (state: RootState) => state.nativeFilters.filters;
const selectDataMask = (state: RootState) => state.dataMask;
const selectAllSliceIds = (state: RootState) => state.dashboardState.sliceIds;
// TODO: move to Dashboard.jsx when it's refactored to functional component
const selectActiveFilters = createSelector(
  [
    selectChartConfiguration,
    selectNativeFilters,
    selectDataMask,
    selectAllSliceIds,
  ],
  (chartConfiguration, nativeFilters, dataMask, allSliceIds) => ({
    ...getActiveFilters(),
    ...getAllActiveFilters({
      // eslint-disable-next-line camelcase
      chartConfiguration,
      nativeFilters,
      dataMask,
      allSliceIds,
    }),
  }),
);

export const DashboardPage: FC<PageProps> = ({ idOrSlug }: PageProps) => {
  const theme = useTheme();
  const dispatch = useDispatch();
  const history = useHistory();
  const dashboardPageId = useMemo(() => nanoid(), []);
  const reduxTheme = useSelector(
    (state: RootState) => state.dashboardInfo.theme,
  );
  const { addDangerToast } = useToasts();
  const { result: dashboard, error: dashboardApiError } =
    useDashboard(idOrSlug);
  const { result: charts, error: chartsApiError } =
    useDashboardCharts(idOrSlug);
  const {
    result: datasets,
    error: datasetsApiError,
    status,
  } = useDashboardDatasets(idOrSlug);
  const [hydratedScope, setHydratedScope] = useState<string>();
  const [settings, setSettings] = useState<{
    id: number;
    userId?: number;
    filters: Awaited<ReturnType<typeof loadDashboardDataMask>>;
    rowLimits: ChartRowLimits | null;
    chartSorts: ChartSorts | null;
  }>();
  const hydratedFilterScope = useRef<string>();
  const lastSavedDataMaskTextRef = useRef<string | null>(null);

  const currentDataMask = useSelector((state: RootState) => state.dataMask);
  const { userId } = useSelector((state: RootState) => state.user || {});

  const error = dashboardApiError || chartsApiError;
  const readyToRender = Boolean(dashboard && charts);
  const { dashboard_title, id = 0 } = dashboard || {};
  const initialDashboard = getBootstrapData().dashboard;
  const settingsId =
    id ||
    (/^\d+$/.test(idOrSlug) ? Number(idOrSlug) : 0) ||
    (initialDashboard?.slug === idOrSlug ? initialDashboard.id : 0);
  const scope = JSON.stringify([userId, id]);
  const saveQueuedFilterState = useMemo(
    () =>
      createFilterStateSaveQueue(async value => {
        if (
          !id ||
          !userId ||
          hydratedFilterScope.current !== scope ||
          value === lastSavedDataMaskTextRef.current
        )
          return;
        const result = await saveLastFilterValue(id, value);
        if (result !== null && hydratedFilterScope.current === scope) {
          lastSavedDataMaskTextRef.current = value;
          clearPendingFilterState(userId, id, value);
        }
      }),
    [id, userId, scope],
  );

  // Get CSS from dashboardInfo (unified properties location)
  const css =
    useSelector((state: RootState) => state.dashboardInfo.css) ||
    dashboard?.css;

  useEffect(() => {
    // mark tab id as redundant when user closes browser tab - a new id will be
    // generated next time user opens a dashboard and the old one won't be reused
    const handleTabClose = () => {
      const dashboardsContexts = getDashboardContextLocalStorage();
      setItem(LocalStorageKeys.DashboardExploreContext, {
        ...dashboardsContexts,
        [dashboardPageId]: {
          ...dashboardsContexts[dashboardPageId],
          isRedundant: true,
        },
      });
    };
    window.addEventListener('beforeunload', handleTabClose);
    return () => {
      window.removeEventListener('beforeunload', handleTabClose);
    };
  }, [dashboardPageId]);

  useEffect(() => {
    dispatch(setDatasetsStatus(status));
  }, [dispatch, status]);

  useEffect(() => {
    let isMounted = true;

    if (!id || !userId) {
      dispatch(setPersonalChartTemplates({}));
      dispatch(setDashboardPivotLayout(null));
      dispatch(setPivotTemplateLibrary(null));
      return () => {
        isMounted = false;
      };
    }

    dispatch(setPersonalChartTemplates({}));
    dispatch(setDashboardPivotLayout(null));
    dispatch(setPivotTemplateLibrary(null, false, true));
    Promise.all([getDashboardChartTemplates(id), getPivotTemplateLibrary(id)])
      .then(([templates, library]) => {
        if (isMounted) {
          dispatch(setPersonalChartTemplates(templates));
          dispatch(setPivotTemplateLibrary(library, true));
        }
      })
      .catch(() => {
        // Keep writes disabled when the library could not be loaded.
        if (isMounted) dispatch(setPivotTemplateLibrary(null));
      });

    return () => {
      isMounted = false;
    };
  }, [dispatch, id, userId]);

  useEffect(() => {
    let active = true;
    async function readSettings() {
      const [filters, rowLimits, chartSorts] = await Promise.all([
        loadDashboardDataMask(settingsId, userId),
        userId
          ? getChartRowLimits(settingsId).catch(() => {
              addDangerToast(
                t(
                  'Unable to load row limits. Reload the dashboard to try again.',
                ),
              );
              return null;
            })
          : Promise.resolve(null),
        userId
          ? getChartSorts(settingsId).catch(() => {
              addDangerToast(
                t(
                  'Unable to load personal sorting. Reload the dashboard to try again.',
                ),
              );
              return null;
            })
          : Promise.resolve(null),
      ]);

      if (active)
        setSettings({ id: settingsId, userId, filters, rowLimits, chartSorts });
    }
    if (settingsId) readSettings();
    return () => {
      active = false;
    };
  }, [settingsId, userId, addDangerToast]);

  useEffect(() => {
    if (
      !readyToRender ||
      !settings ||
      settings.id !== id ||
      settings.userId !== userId
    )
      return;
    const {
      filters: {
        dataMask,
        hasPendingFilterState,
        activeTabs,
        chartStates,
        anchor,
      },
      rowLimits,
      chartSorts,
    } = settings;
    hydratedFilterScope.current = scope;
    lastSavedDataMaskTextRef.current = hasPendingFilterState
      ? null
      : serializeLastFilterState(dataMask);
    dispatch(setChartRowLimits(rowLimits));
    const recoveredSorts = chartSorts === null ? null : { ...chartSorts };
    if (recoveredSorts && userId) {
      const pendingSorts = readPendingChartSorts(userId, id);
      Object.entries(pendingSorts).forEach(([chartId, sort]) => {
        if (sort === null) delete recoveredSorts[chartId];
        else recoveredSorts[chartId] = sort;
        saveQueuedChartSort(userId, id, Number(chartId), sort).catch(() =>
          addDangerToast(
            t(
              'Unable to save personal sorting. Your pending choice is kept on this browser.',
            ),
          ),
        );
      });
    }
    dispatch(setChartSorts(recoveredSorts));
    if (userId && recoveredSorts) {
      charts?.forEach(chart => {
        const mask = dataMask[chart.id];
        if (mask?.ownState) {
          const { personalSort: _event, ...ownState } = mask.ownState;
          dataMask[chart.id] = { ...mask, ownState };
        }
        if (chart.form_data?.viz_type !== 'table') return;
        const page = readPersonalChartViewport(
          userId,
          id,
          chart.id,
          JSON.stringify(recoveredSorts[chart.id] ?? null),
        );
        if (page?.currentPage === undefined) return;
        // Explicit URL or permalink browsing state takes precedence.
        dataMask[chart.id] = {
          ...dataMask[chart.id],
          ownState:
            getUrlParam(URL_PARAMS.permalinkKey) ||
            getUrlParam(URL_PARAMS.nativeFiltersKey) ||
            getUrlParam(URL_PARAMS.nativeFilters)
              ? {
                  currentPage: page.currentPage,
                  ...(page.pageSize ? { pageSize: page.pageSize } : {}),
                  ...dataMask[chart.id]?.ownState,
                }
              : {
                  ...dataMask[chart.id]?.ownState,
                  currentPage: page.currentPage,
                  ...(page.pageSize ? { pageSize: page.pageSize } : {}),
                },
        };
      });
    }
    dispatch(
      hydrateDashboard({
        history,
        dashboard: dashboard!,
        charts: charts!,
        activeTabs: activeTabs ?? null,
        dataMask,
        chartStates: chartStates ?? null,
      } as unknown as Parameters<typeof hydrateDashboard>[0]),
    );

    // Scroll to anchor element if specified in permalink state
    if (anchor) {
      // Use setTimeout to ensure the DOM has been updated after hydration
      setTimeout(() => {
        const element = document.getElementById(anchor);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth' });
        }
      }, 0);
    }
    setHydratedScope(scope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyToRender, settings, scope]);

  // Save dataMask (including chart-level filters) for last-filter-state restoration
  const dataMaskRef = useRef(currentDataMask);
  dataMaskRef.current = currentDataMask;
  useEffect(() => {
    if (!id || !userId || hydratedFilterScope.current !== scope) return;
    const timer = setTimeout(() => {
      const dataMaskText = serializeLastFilterState(dataMaskRef.current);
      if (
        shouldSaveLastFilterState(
          dataMaskRef.current,
          lastSavedDataMaskTextRef.current,
        )
      ) {
        saveQueuedFilterState(dataMaskText).catch(logging.error);
      }
    }, 2000);
    return () => clearTimeout(timer);
  }, [
    id,
    currentDataMask,
    scope,
    userId,
    history.location.search,
    saveQueuedFilterState,
  ]);

  // Capture original title before any effects run
  const originalTitle = useMemo(() => document.title, []);

  // Update document title when dashboard title changes
  useEffect(() => {
    if (dashboard_title) {
      document.title = dashboard_title;
    }
  }, [dashboard_title]);

  // Restore original title on unmount
  useEffect(
    () => () => {
      document.title =
        originalTitle ||
        theme?.brandAppName ||
        theme?.brandLogoAlt ||
        'Superset';
    },
    [originalTitle, theme?.brandAppName, theme?.brandLogoAlt],
  );

  useEffect(() => {
    if (typeof css === 'string') {
      // returning will clean up custom css
      // when dashboard unmounts or changes
      return injectCustomCss(css);
    }
    return () => {};
  }, [css]);

  useEffect(() => {
    if (datasetsApiError) {
      addDangerToast(
        t('Error loading chart datasources. Filters may not work correctly.'),
      );
    } else {
      dispatch(setDatasources(datasets));
    }
  }, [addDangerToast, datasets, datasetsApiError, dispatch]);

  const relevantDataMask = useSelector(selectRelevantDatamask);
  const activeFilters = useSelector(selectActiveFilters);

  if (error) throw error; // caught in error boundary

  const globalStyles = useMemo(
    () => [
      filterCardPopoverStyle(),
      headerStyles(theme),
      chartContextMenuStyles(theme),
      focusStyle(theme),
      chartHeaderStyles(theme),
    ],
    [theme],
  );

  if (error) throw error; // caught in error boundary

  const DashboardBuilderComponent = useMemo(() => <DashboardBuilder />, []);
  return (
    <>
      <Global styles={globalStyles} />
      {readyToRender && hydratedScope === scope ? (
        <>
          <SyncDashboardState dashboardPageId={dashboardPageId} />
          <DashboardPageIdContext.Provider value={dashboardPageId}>
            <CrudThemeProvider
              theme={reduxTheme !== undefined ? reduxTheme : dashboard?.theme}
            >
              <AutoRefreshProvider>
                <DashboardContainer
                  activeFilters={activeFilters as ActiveFilters}
                  ownDataCharts={relevantDataMask}
                >
                  {DashboardBuilderComponent}
                </DashboardContainer>
              </AutoRefreshProvider>
            </CrudThemeProvider>
          </DashboardPageIdContext.Provider>
        </>
      ) : (
        <Loading />
      )}
    </>
  );
};

export default DashboardPage;
