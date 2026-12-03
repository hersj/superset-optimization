import { t } from '@apache-superset/core/translation';
import { ChartMetadata, ChartPlugin } from '@superset-ui/core';
import buildQuery from './buildQuery';
import controlPanel from './controlPanel';
import transformProps from './transformProps';
import thumbnail from '../../plugin-chart-echarts/src/BigNumber/BigNumberTotal/images/thumbnail.png';
import thumbnailDark from '../../plugin-chart-echarts/src/BigNumber/BigNumberTotal/images/thumbnail-dark.png';

export default class TargetProgressChartPlugin extends ChartPlugin {
  constructor() {
    super({
      metadata: new ChartMetadata({
        name: '目标进度轨道卡',
        description:
          '通用目标完成进度卡片（支持单指标总卡与按维度拆分多卡网格），直观展示实际值、进度轨道及底线/达标/挑战三档刻度与达成率',
        category: t('KPI'),
        tags: ['目标', '进度条', '三档目标', t('KPI'), t('Business')],
        thumbnail,
        thumbnailDark,
      }),
      controlPanel,
      buildQuery,
      transformProps,
      loadChart: () => import('./TargetProgressChart'),
    });
  }
}
