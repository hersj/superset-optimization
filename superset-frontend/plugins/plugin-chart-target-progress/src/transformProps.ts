import {
  ChartProps,
  getColumnLabel,
  getMetricLabel,
  getNumberFormatter,
  QueryFormMetric,
} from '@superset-ui/core';
import {
  DisplayMode,
  ScaleMode,
  SortMode,
  TargetProgressCardItem,
  TargetProgressChartProps,
  TargetProgressFormData,
  TierMarkerItem,
  TierStatus,
} from './types';

const TIER_COLORS = {
  baseline: { tick: '#B6C3CE', text: '#8FA3B3' },
  target: { tick: '#1E7A8C', text: '#1E7A8C' },
  challenge: { tick: '#C89B4F', text: '#C89B4F' },
} as const;

const PROGRESS_BAR_COLORS: Record<TierStatus, string> = {
  challenge: '#1E8E6E',
  target: '#1E7A8C',
  baseline: '#94A9B8',
  below_baseline: '#94A9B8',
  no_actual: '#CBD5E1',
  no_target: '#94A9B8',
};

const TIER_LABELS: Record<TierStatus, string> = {
  challenge: '超挑战',
  target: '已达标',
  baseline: '达底线',
  below_baseline: '未达底线',
  no_actual: '暂无实际',
  no_target: '未设目标',
};

function toNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function metricKey(metric?: QueryFormMetric): string | null {
  if (!metric) return null;
  const label = getMetricLabel(metric);
  return label || null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function pickField<T>(
  raw: Record<string, unknown>,
  camel: Record<string, unknown>,
  snakeKey: string,
  camelKey: string,
): T | undefined {
  if (raw[snakeKey] !== undefined) return raw[snakeKey] as T;
  if (camel[camelKey] !== undefined) return camel[camelKey] as T;
  if (camel[snakeKey] !== undefined) return camel[snakeKey] as T;
  if (raw[camelKey] !== undefined) return raw[camelKey] as T;
  return undefined;
}

function computeTierStatus(
  actual: number | null,
  baseline: number | null,
  target: number | null,
  challenge: number | null,
): TierStatus {
  const hasAnyTarget =
    baseline !== null || target !== null || challenge !== null;
  if (!hasAnyTarget) return 'no_target';
  if (actual === null) return 'no_actual';
  if (challenge !== null && actual >= challenge) return 'challenge';
  if (target !== null && actual >= target) return 'target';
  if (baseline !== null && actual >= baseline) return 'baseline';
  return 'below_baseline';
}

function shortUnitLabel(unitSuffix: string): string {
  if (unitSuffix === '万美元') return '万';
  return unitSuffix;
}

function formatTierProgress(
  actual: number | null,
  goal: number,
  useDeltaMode: boolean,
  isPercentMetric: boolean,
  unitSuffix: string,
): string {
  if (actual === null) return '—';
  if (!useDeltaMode && goal > 0) {
    const pct = (actual / goal) * 100;
    return `${pct.toFixed(1)}%`;
  }
  const gap = actual - goal;
  const sign = gap >= 0 ? '+' : '';
  if (isPercentMetric) {
    return `${sign}${(gap * 100).toFixed(2)}pp`;
  }
  const shortUnit = shortUnitLabel(unitSuffix);
  return `${sign}${gap.toFixed(1)}${shortUnit}`;
}

function computeTrackPositions(
  actual: number | null,
  baseline: number | null,
  target: number | null,
  challenge: number | null,
  scaleMode: ScaleMode,
): {
  actualPct: number | null;
  tierPct: Partial<Record<'baseline' | 'target' | 'challenge', number>>;
} {
  const numericValues = [actual, baseline, target, challenge].filter(
    (v): v is number => v !== null,
  );

  // Smart dual-zone piecewise scale prevents adjacent ticks (e.g. 165/170/180) from colliding
  if (
    scaleMode === 'smart' &&
    baseline !== null &&
    target !== null &&
    challenge !== null &&
    baseline <= target &&
    target <= challenge &&
    challenge > baseline
  ) {
    const basePos = 56;
    const challPos = 90;
    const tierSpan = challenge - baseline;
    const targetRatio = clamp((target - baseline) / tierSpan, 0.25, 0.75);
    const targetPos = basePos + targetRatio * (challPos - basePos);

    const anchorMin =
      baseline > 0 && (actual === null || actual >= 0)
        ? 0
        : Math.min(baseline, actual ?? baseline) -
          Math.max(tierSpan * 0.6, Math.abs(baseline) * 0.35, 1);

    let actualPct: number | null = null;
    if (actual !== null) {
      if (actual <= baseline) {
        const ratio = clamp(
          (actual - anchorMin) / Math.max(baseline - anchorMin, 1e-9),
          0,
          1,
        );
        actualPct = 3 + ratio * (basePos - 3);
      } else if (actual <= target) {
        const ratio = clamp(
          (actual - baseline) / Math.max(target - baseline, 1e-9),
          0,
          1,
        );
        actualPct = basePos + ratio * (targetPos - basePos);
      } else if (actual <= challenge) {
        const ratio = clamp(
          (actual - target) / Math.max(challenge - target, 1e-9),
          0,
          1,
        );
        actualPct = targetPos + ratio * (challPos - targetPos);
      } else {
        const over =
          (actual - challenge) /
          Math.max(tierSpan, Math.abs(challenge) * 0.15, 1);
        actualPct =
          challPos + clamp(Math.atan(over * 1.4) / (Math.PI / 2), 0.15, 1) * 7.5;
      }
    }

    return {
      actualPct,
      tierPct: {
        baseline: basePos,
        target: targetPos,
        challenge: challPos,
      },
    };
  }

  let minScale = 0;
  let maxScale = 1;
  if (numericValues.length > 0) {
    const rawMin = Math.min(...numericValues);
    const rawMax = Math.max(...numericValues);
    if (rawMin >= 0) {
      minScale = 0;
      maxScale = rawMax > 0 ? rawMax * 1.07 : 1;
    } else {
      const span = Math.max(rawMax - rawMin, Math.abs(rawMin) * 0.2, 1);
      minScale = rawMin - span * 0.14;
      maxScale = Math.max(rawMax, 0) + span * 0.14;
    }
  }
  const range = Math.max(maxScale - minScale, 1e-9);
  const toPct = (v: number) => clamp(((v - minScale) / range) * 100, 2, 98);

  return {
    actualPct: actual !== null ? toPct(actual) : null,
    tierPct: {
      ...(baseline !== null ? { baseline: toPct(baseline) } : {}),
      ...(target !== null ? { target: toPct(target) } : {}),
      ...(challenge !== null ? { challenge: toPct(challenge) } : {}),
    },
  };
}

function buildCardItem(params: {
  id: string;
  rawGroupValue?: string;
  title: string;
  isSummary?: boolean;
  actual: number | null;
  baseline: number | null;
  target: number | null;
  challenge: number | null;
  badgeValue: number | null;
  unitSuffix: string;
  valueFormatter: (v: number) => string;
  badgeFormatter: (v: number) => string;
  isPercentMetric: boolean;
  badgePrefix: string;
  showTierBadge: boolean;
  scaleMode: ScaleMode;
  baselineLabel: string;
  targetLabel: string;
  challengeLabel: string;
}): TargetProgressCardItem {
  const {
    id,
    rawGroupValue,
    title,
    isSummary,
    actual,
    baseline,
    target,
    challenge,
    badgeValue,
    unitSuffix,
    valueFormatter,
    badgeFormatter,
    isPercentMetric,
    badgePrefix,
    showTierBadge,
    scaleMode,
    baselineLabel,
    targetLabel,
    challengeLabel,
  } = params;

  const tierStatus = computeTierStatus(actual, baseline, target, challenge);
  const tierLabel = TIER_LABELS[tierStatus];
  const { actualPct, tierPct } = computeTrackPositions(
    actual,
    baseline,
    target,
    challenge,
    scaleMode,
  );

  // If any configured tier target is <= 0 (e.g., negative profit targets), use signed delta consistently across all tiers
  const presentTierValues = [baseline, target, challenge].filter(
    (v): v is number => v !== null,
  );
  const useDeltaMode = presentTierValues.some(v => v <= 0);

  const tierDefs: Array<{
    key: 'baseline' | 'target' | 'challenge';
    label: string;
    value: number | null;
  }> = [
    { key: 'baseline', label: baselineLabel, value: baseline },
    { key: 'target', label: targetLabel, value: target },
    { key: 'challenge', label: challengeLabel, value: challenge },
  ];

  const tiers: TierMarkerItem[] = tierDefs
    .filter(
      (
        item,
      ): item is {
        key: 'baseline' | 'target' | 'challenge';
        label: string;
        value: number;
      } => item.value !== null,
    )
    .map(item => ({
      key: item.key,
      label: item.label,
      value: item.value,
      formattedValue: valueFormatter(item.value),
      positionPct: tierPct[item.key] ?? 50,
      progressText: formatTierProgress(
        actual,
        item.value,
        useDeltaMode,
        isPercentMetric,
        unitSuffix,
      ),
      color: TIER_COLORS[item.key].tick,
      textColor: TIER_COLORS[item.key].text,
    }));

  let badgeText: string | null = null;
  let badgeTone: TargetProgressCardItem['badgeTone'] = 'neutral';
  if (badgeValue !== null) {
    badgeText = `${badgePrefix}${badgeFormatter(badgeValue)}`;
    badgeTone =
      badgeValue > 0 ? 'positive' : badgeValue < 0 ? 'negative' : 'neutral';
  } else if (showTierBadge) {
    badgeText = tierLabel;
    if (tierStatus === 'challenge') badgeTone = 'positive';
    else if (tierStatus === 'target') badgeTone = 'info';
    else if (tierStatus === 'baseline') badgeTone = 'warning';
    else if (tierStatus === 'below_baseline') badgeTone = 'negative';
    else badgeTone = 'neutral';
  }

  const formattedActual = actual !== null ? valueFormatter(actual) : '—';
  const unitDisplay = unitSuffix ? ` ${unitSuffix}` : '';
  let gapTargetText: string | null = null;
  if (target !== null && actual !== null) {
    const gap = actual - target;
    const sign = gap >= 0 ? '+' : '';
    gapTargetText = isPercentMetric
      ? `${sign}${(gap * 100).toFixed(2)}pp`
      : `${sign}${gap.toFixed(1)}${unitDisplay}`;
  }

  return {
    id,
    rawGroupValue,
    title,
    isSummary,
    actualValue: actual,
    formattedActual,
    unitSuffix,
    actualPct,
    progressColor: PROGRESS_BAR_COLORS[tierStatus],
    tierStatus,
    tierLabel,
    badgeText,
    badgeTone,
    tiers,
    gapTargetText,
  };
}

export default function transformProps(
  chartProps: ChartProps,
): TargetProgressChartProps {
  const {
    width,
    height,
    formData: camelFormData,
    rawFormData,
    queriesData,
    hooks,
    filterState,
    emitCrossFilters,
  } = chartProps;
  const raw = (rawFormData || {}) as Record<string, unknown>;
  const camel = (camelFormData || {}) as Record<string, unknown>;
  const rows: Record<string, unknown>[] = queriesData?.[0]?.data || [];

  const actualMetric = pickField<QueryFormMetric>(
    raw,
    camel,
    'actual_metric',
    'actualMetric',
  );
  const baselineMetric = pickField<QueryFormMetric>(
    raw,
    camel,
    'baseline_metric',
    'baselineMetric',
  );
  const targetMetric = pickField<QueryFormMetric>(
    raw,
    camel,
    'target_metric',
    'targetMetric',
  );
  const challengeMetric = pickField<QueryFormMetric>(
    raw,
    camel,
    'challenge_metric',
    'challengeMetric',
  );
  const badgeMetric = pickField<QueryFormMetric>(
    raw,
    camel,
    'badge_metric',
    'badgeMetric',
  );

  const actualKey = metricKey(actualMetric);
  const baselineKey = metricKey(baselineMetric);
  const targetKey = metricKey(targetMetric);
  const challengeKey = metricKey(challengeMetric);
  const badgeKey = metricKey(badgeMetric);

  const rawGroupby = pickField<TargetProgressFormData['groupby']>(
    raw,
    camel,
    'groupby',
    'groupby',
  );
  const groupbyCols = (Array.isArray(rawGroupby) ? rawGroupby : [])
    .map(c => getColumnLabel(c))
    .filter(Boolean);
  const isGrouped = groupbyCols.length > 0;
  const groupbyColumn = groupbyCols.length === 1 ? groupbyCols[0] : null;

  const valueFormat =
    pickField<string>(raw, camel, 'value_format', 'valueFormat') || ',.1f';
  const badgeFormat =
    pickField<string>(raw, camel, 'badge_format', 'badgeFormat') || '+,.1%';
  const valueFormatter = getNumberFormatter(valueFormat);
  const badgeFormatter = getNumberFormatter(badgeFormat);
  const isPercentMetric = valueFormat.includes('%');

  const unitSuffix = (
    pickField<string>(raw, camel, 'unit_suffix', 'unitSuffix') || ''
  ).trim();
  const badgePrefix =
    pickField<string>(raw, camel, 'badge_prefix', 'badgePrefix') || '';
  const showTierBadge =
    pickField<boolean>(raw, camel, 'show_tier_badge', 'showTierBadge') !==
    false;
  const hideSingleTitle = Boolean(
    pickField<boolean>(raw, camel, 'hide_single_title', 'hideSingleTitle'),
  );
  const displayMode: DisplayMode =
    pickField<DisplayMode>(raw, camel, 'display_mode', 'displayMode') ===
    'cards'
      ? 'cards'
      : 'list';
  const scaleMode: ScaleMode =
    pickField<ScaleMode>(raw, camel, 'scale_mode', 'scaleMode') === 'linear'
      ? 'linear'
      : 'smart';
  const rawDefaultVisible = pickField<string | number>(
    raw,
    camel,
    'default_visible_count',
    'defaultVisibleCount',
  );
  const defaultVisibleCount =
    rawDefaultVisible === undefined || rawDefaultVisible === ''
      ? 5
      : Math.max(0, Number(rawDefaultVisible) || 0);

  const baselineLabel =
    (
      pickField<string>(raw, camel, 'baseline_label', 'baselineLabel') || '底线'
    ).trim() || '底线';
  const targetLabel =
    (
      pickField<string>(raw, camel, 'target_label', 'targetLabel') || '达标'
    ).trim() || '达标';
  const challengeLabel =
    (
      pickField<string>(raw, camel, 'challenge_label', 'challengeLabel') ||
      '挑战'
    ).trim() || '挑战';
  const sortBy: SortMode =
    (pickField<SortMode>(raw, camel, 'sort_by', 'sortBy') as SortMode) ||
    'target_desc';
  const showSummaryCard = Boolean(
    pickField<boolean>(raw, camel, 'show_summary_card', 'showSummaryCard'),
  );
  const cardTitleInput = (
    pickField<string>(raw, camel, 'card_title', 'cardTitle') || ''
  ).trim();

  const rawCardsPerRow = pickField<string | number>(
    raw,
    camel,
    'cards_per_row',
    'cardsPerRow',
  );
  const cardsPerRow: number | 'auto' =
    rawCardsPerRow === 'auto'
      ? 'auto'
      : Math.max(1, Math.min(4, Number(rawCardsPerRow) || 3));

  // Detect whether Superset native/adhoc filters are actively narrowing the grouped dimension or tiers
  const extraFormData = (pickField<Record<string, unknown>>(
    raw,
    camel,
    'extra_form_data',
    'extraFormData',
  ) || {}) as Record<string, unknown>;
  const extraFilters = Array.isArray(extraFormData.filters)
    ? (extraFormData.filters as Array<{ col?: unknown }>)
    : [];
  const hasDimensionFilter =
    groupbyColumn !== null &&
    extraFilters.some(f => {
      const col = typeof f?.col === 'string' ? f.col : '';
      return col === groupbyColumn || col.includes('tier') || col.includes('status');
    });
  const hasExternalFilter = hasDimensionFilter || extraFilters.length > 1;

  const selectedValues = Array.isArray(filterState?.value)
    ? filterState.value.map(v => String(v))
    : [];

  const shared = {
    unitSuffix,
    valueFormatter,
    badgeFormatter,
    isPercentMetric,
    badgePrefix,
    showTierBadge,
    scaleMode,
    baselineLabel,
    targetLabel,
    challengeLabel,
  };

  if (!isGrouped) {
    const row = rows[0] || {};
    const title = cardTitleInput || actualKey || '目标完成进度';
    const card = buildCardItem({
      id: 'single',
      title,
      actual: actualKey ? toNumber(row[actualKey]) : null,
      baseline: baselineKey ? toNumber(row[baselineKey]) : null,
      target: targetKey ? toNumber(row[targetKey]) : null,
      challenge: challengeKey ? toNumber(row[challengeKey]) : null,
      badgeValue: badgeKey ? toNumber(row[badgeKey]) : null,
      ...shared,
    });
    return {
      width,
      height,
      cards: [card],
      cardsPerRow: 1,
      displayMode: 'cards',
      isGrouped: false,
      hideSingleTitle,
      defaultVisibleCount: 0,
      hasExternalFilter,
      groupbyColumn: null,
      emitCrossFilters: false,
      selectedValues: [],
      setDataMask: hooks?.setDataMask,
      filterState,
    };
  }

  type RowEntry = {
    title: string;
    rawGroupValue?: string;
    actual: number | null;
    baseline: number | null;
    target: number | null;
    challenge: number | null;
    badgeValue: number | null;
    rate: number;
  };

  const entries: RowEntry[] = rows.map((row, idx) => {
    const groupParts = groupbyCols
      .map(col =>
        row[col] === null || row[col] === undefined ? '' : String(row[col]),
      )
      .filter(Boolean);
    const title = groupParts.join(' · ') || `未分组 #${idx + 1}`;
    const rawGroupValue =
      groupbyColumn && row[groupbyColumn] !== null && row[groupbyColumn] !== undefined
        ? String(row[groupbyColumn])
        : undefined;
    const actual = actualKey ? toNumber(row[actualKey]) : null;
    const baseline = baselineKey ? toNumber(row[baselineKey]) : null;
    const target = targetKey ? toNumber(row[targetKey]) : null;
    const challenge = challengeKey ? toNumber(row[challengeKey]) : null;
    const badgeValue = badgeKey ? toNumber(row[badgeKey]) : null;
    const rate =
      actual !== null && target !== null && target > 0
        ? actual / target
        : -Infinity;
    return {
      title,
      rawGroupValue,
      actual,
      baseline,
      target,
      challenge,
      badgeValue,
      rate,
    };
  });

  entries.sort((a, b) => {
    if (sortBy === 'label_asc') return a.title.localeCompare(b.title, 'zh-CN');
    if (sortBy === 'actual_desc')
      return (b.actual ?? -Infinity) - (a.actual ?? -Infinity);
    if (sortBy === 'rate_desc') return b.rate - a.rate;
    if (sortBy === 'rate_asc') return a.rate - b.rate;
    return (b.target ?? -Infinity) - (a.target ?? -Infinity);
  });

  const cards: TargetProgressCardItem[] = [];
  if (showSummaryCard && entries.length > 1 && !isPercentMetric) {
    const sumOrNull = (vals: (number | null)[]) => {
      const present = vals.filter((v): v is number => v !== null);
      return present.length > 0 ? present.reduce((acc, v) => acc + v, 0) : null;
    };
    const aligned = entries.filter(
      e =>
        e.actual !== null &&
        (e.target !== null || e.baseline !== null || e.challenge !== null),
    );
    const scope = aligned.length > 0 ? aligned : entries;
    cards.push(
      buildCardItem({
        id: '__summary__',
        title: '合计',
        isSummary: true,
        actual: sumOrNull(scope.map(e => e.actual)),
        baseline: sumOrNull(scope.map(e => e.baseline)),
        target: sumOrNull(scope.map(e => e.target)),
        challenge: sumOrNull(scope.map(e => e.challenge)),
        badgeValue: null,
        ...shared,
      }),
    );
  }

  entries.forEach((entry, idx) => {
    cards.push(
      buildCardItem({
        id: `${entry.title}-${idx}`,
        rawGroupValue: entry.rawGroupValue,
        title: entry.title,
        actual: entry.actual,
        baseline: entry.baseline,
        target: entry.target,
        challenge: entry.challenge,
        badgeValue: entry.badgeValue,
        ...shared,
      }),
    );
  });

  return {
    width,
    height,
    cards,
    cardsPerRow,
    displayMode,
    isGrouped: true,
    hideSingleTitle: false,
    defaultVisibleCount,
    hasExternalFilter,
    groupbyColumn,
    emitCrossFilters: Boolean(emitCrossFilters),
    selectedValues,
    setDataMask: hooks?.setDataMask,
    filterState,
  };
}
