import { t } from '@apache-superset/core/translation';
import { Behavior, ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';

const THUMBNAIL_SVG = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
  <rect width="320" height="200" rx="14" fill="#F8FAFC"/>
  <rect x="20" y="22" width="280" height="156" rx="12" fill="#FFFFFF" stroke="#E5E9F0" stroke-width="1.5"/>
  <rect x="38" y="40" width="96" height="10" rx="4" fill="#CBD5E1"/>
  <rect x="224" y="36" width="58" height="20" rx="6" fill="#EFF8FA" stroke="#C2E2E8"/>
  <text x="253" y="50" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="600" fill="#1E7A8C">已达标</text>
  <text x="38" y="84" font-family="sans-serif" font-size="26" font-weight="700" fill="#0F172A">7,335.1</text>
  <text x="136" y="84" font-family="sans-serif" font-size="11" fill="#8C95A6">万美元</text>
  <rect x="38" y="104" width="244" height="8" rx="4" fill="#EBF0F5"/>
  <rect x="38" y="104" width="150" height="8" rx="4" fill="#94A9B8"/>
  <rect x="204" y="99" width="2.5" height="18" rx="1" fill="#B6C3CE"/>
  <rect x="236" y="99" width="2.5" height="18" rx="1" fill="#1E7A8C"/>
  <rect x="268" y="99" width="2.5" height="18" rx="1" fill="#C89B4F"/>
  <circle cx="188" cy="108" r="6" fill="#FFFFFF" stroke="#94A9B8" stroke-width="2.5"/>
  <rect x="38" y="132" width="6" height="6" rx="1.5" fill="#B6C3CE"/>
  <text x="48" y="138" font-family="sans-serif" font-size="10" fill="#8C95A6">底线</text>
  <text x="38" y="153" font-family="sans-serif" font-size="11" font-weight="700" fill="#0F172A">10,200.0</text>
  <text x="38" y="166" font-family="sans-serif" font-size="10" font-weight="600" fill="#8FA3B3">71.9%</text>
  <rect x="128" y="132" width="6" height="6" rx="1.5" fill="#1E7A8C"/>
  <text x="138" y="138" font-family="sans-serif" font-size="10" fill="#8C95A6">达标</text>
  <text x="128" y="153" font-family="sans-serif" font-size="11" font-weight="700" fill="#0F172A">12,000.0</text>
  <text x="128" y="166" font-family="sans-serif" font-size="10" font-weight="600" fill="#1E7A8C">61.1%</text>
  <rect x="218" y="132" width="6" height="6" rx="1.5" fill="#C89B4F"/>
  <text x="228" y="138" font-family="sans-serif" font-size="10" fill="#8C95A6">挑战</text>
  <text x="218" y="153" font-family="sans-serif" font-size="11" font-weight="700" fill="#0F172A">13,000.0</text>
  <text x="218" y="166" font-family="sans-serif" font-size="10" font-weight="600" fill="#C89B4F">56.4%</text>
</svg>`,
)}`;

export default class TargetProgressChartPlugin extends ChartPlugin {
  constructor() {
    super({
      metadata: new ChartMetadata({
        name: '目标进度轨道卡',
        description:
          '通用目标完成进度可视化（单卡 / 紧凑轨道行 / 自适应卡片网格），原生支持筛选器联动与跨图筛选',
        category: t('KPI'),
        tags: ['目标', '进度条', '三档目标', t('KPI'), t('Business')],
        behaviors: [Behavior.InteractiveChart],
        thumbnail: THUMBNAIL_SVG,
        thumbnailDark: THUMBNAIL_SVG,
      }),
      controlPanel,
      buildQuery,
      transformProps,
      loadChart: () => import('./TargetProgressChart'),
    });
  }
}
