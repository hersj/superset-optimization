import {
  buildQueryContext,
  getMetricLabel,
  QueryFormMetric,
} from '@superset-ui/core';
import { TargetProgressFormData } from './types';

function collectMetrics(formData: TargetProgressFormData): QueryFormMetric[] {
  const candidates = [
    formData.actual_metric,
    formData.baseline_metric,
    formData.target_metric,
    formData.challenge_metric,
    formData.badge_metric,
  ];
  const seen = new Set<string>();
  const result: QueryFormMetric[] = [];
  for (const m of candidates) {
    if (!m) continue;
    const label = getMetricLabel(m);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    result.push(m);
  }
  return result;
}

export default function buildQuery(formData: TargetProgressFormData) {
  const metrics = collectMetrics(formData);
  const columns = Array.isArray(formData.groupby) ? formData.groupby : [];

  return buildQueryContext(formData, baseQueryObject => [
    {
      ...baseQueryObject,
      columns,
      metrics,
      row_limit: columns.length > 0 ? Number(formData.row_limit || 100) : 1,
    },
  ]);
}
