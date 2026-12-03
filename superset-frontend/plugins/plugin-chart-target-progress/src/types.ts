import {
  QueryFormColumn,
  QueryFormData,
  QueryFormMetric,
} from '@superset-ui/core';

export type TierStatus =
  | 'challenge'
  | 'target'
  | 'baseline'
  | 'below_baseline'
  | 'no_actual'
  | 'no_target';

export type SortMode = 'target_desc' | 'actual_desc' | 'rate_desc' | 'label_asc';

export interface TargetProgressFormData extends QueryFormData {
  groupby?: QueryFormColumn[];
  actual_metric?: QueryFormMetric;
  baseline_metric?: QueryFormMetric;
  target_metric?: QueryFormMetric;
  challenge_metric?: QueryFormMetric;
  badge_metric?: QueryFormMetric;
  card_title?: string;
  unit_suffix?: string;
  value_format?: string;
  badge_prefix?: string;
  badge_format?: string;
  show_tier_badge?: boolean;
  baseline_label?: string;
  target_label?: string;
  challenge_label?: string;
  cards_per_row?: string | number;
  show_summary_card?: boolean;
  sort_by?: SortMode;
}

export interface TierMarkerItem {
  key: 'baseline' | 'target' | 'challenge';
  label: string;
  value: number;
  formattedValue: string;
  positionPct: number;
  progressText: string;
  color: string;
  textColor: string;
}

export interface TargetProgressCardItem {
  id: string;
  title: string;
  isSummary?: boolean;
  actualValue: number | null;
  formattedActual: string;
  unitSuffix: string;
  actualPct: number | null;
  progressColor: string;
  tierStatus: TierStatus;
  tierLabel: string;
  badgeText: string | null;
  badgeTone: 'positive' | 'info' | 'warning' | 'negative' | 'neutral';
  tiers: TierMarkerItem[];
  tooltipLines: string[];
}

export interface TargetProgressChartProps {
  width: number;
  height: number;
  cards: TargetProgressCardItem[];
  cardsPerRow: number | 'auto';
  isGrouped: boolean;
}
