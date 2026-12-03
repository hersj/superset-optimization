import transformProps from './transformProps';

describe('plugin-chart-target-progress transformProps', () => {
  const baseProps = {
    width: 420,
    height: 180,
    hooks: {},
    filterState: {},
  } as any;

  it('transforms single KPI card with 3 tiers and optional badge metric', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        card_title: '财年累计配送销售额',
        unit_suffix: '万美元',
        value_format: ',.1f',
        badge_prefix: '同比 ',
        badge_format: '+,.1%',
        actual_metric: 'actual_sales',
        baseline_metric: 'base_sales',
        target_metric: 'target_sales',
        challenge_metric: 'challenge_sales',
        badge_metric: 'yoy_rate',
      },
      queriesData: [
        {
          data: [
            {
              actual_sales: 7335.1,
              base_sales: 10200,
              target_sales: 12000,
              challenge_sales: 13000,
              yoy_rate: -0.2,
            },
          ],
        },
      ],
    });

    expect(result.isGrouped).toBe(false);
    expect(result.cards).toHaveLength(1);
    const card = result.cards[0];
    expect(card.title).toBe('财年累计配送销售额');
    expect(card.formattedActual).toBe('7,335.1');
    expect(card.unitSuffix).toBe('万美元');
    expect(card.badgeText).toBe('同比 -20.0%');
    expect(card.badgeTone).toBe('negative');
    expect(card.tiers.map(t => [t.label, t.progressText])).toEqual([
      ['底线', '71.9%'],
      ['达标', '61.1%'],
      ['挑战', '56.4%'],
    ]);
    // Track positions strictly ordered: actual < baseline < target < challenge
    expect(card.actualPct!).toBeLessThan(card.tiers[0].positionPct);
    expect(card.tiers[0].positionPct).toBeLessThan(card.tiers[1].positionPct);
    expect(card.tiers[1].positionPct).toBeLessThan(card.tiers[2].positionPct);
  });

  it('handles negative profit targets cleanly with delta instead of misleading negative %', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        groupby: ['department_label'],
        unit_suffix: '万',
        value_format: ',.1f',
        actual_metric: 'actual_profit',
        baseline_metric: 'base_profit',
        target_metric: 'target_profit',
        challenge_metric: 'challenge_profit',
        show_tier_badge: true,
      },
      queriesData: [
        {
          data: [
            {
              department_label: '香薰部',
              actual_profit: -21,
              base_profit: -35,
              target_profit: -32,
              challenge_profit: -28,
            },
          ],
        },
      ],
    });

    expect(result.isGrouped).toBe(true);
    const card = result.cards[0];
    expect(card.tierStatus).toBe('challenge');
    expect(card.badgeText).toBe('超挑战');
    expect(card.badgeTone).toBe('positive');
    // Actual (-21) sits to the right of challenge (-28)
    expect(card.actualPct!).toBeGreaterThan(card.tiers[2].positionPct);
    expect(card.tiers[1].progressText).toBe('+11.0 万');
  });

  it('preserves NULL actuals without rendering fake 0.0', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        groupby: ['department_label'],
        actual_metric: 'actual_sales',
        target_metric: 'target_sales',
      },
      queriesData: [
        {
          data: [
            {
              department_label: '多渠道部',
              actual_sales: null,
              target_sales: 13.5,
            },
          ],
        },
      ],
    });

    const card = result.cards[0];
    expect(card.actualValue).toBeNull();
    expect(card.formattedActual).toBe('—');
    expect(card.actualPct).toBeNull();
    expect(card.badgeText).toBe('暂无实际');
    expect(card.tiers[0].progressText).toBe('—');
  });

  it('supports camelCased Superset ChartProps.formData at runtime', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        cardTitle: '全公司同口径 · 当月每日自动刷新',
        unitSuffix: '万美元',
        valueFormat: ',.1f',
        showTierBadge: true,
        actualMetric: { expressionType: 'SQL', label: '实际销售额', sqlExpression: 'SUM(a)' },
        baselineMetric: { expressionType: 'SQL', label: '销售底线', sqlExpression: 'SUM(b)' },
        targetMetric: { expressionType: 'SQL', label: '销售达标', sqlExpression: 'SUM(t)' },
        challengeMetric: { expressionType: 'SQL', label: '销售挑战', sqlExpression: 'SUM(c)' },
      },
      queriesData: [
        {
          data: [
            {
              实际销售额: 1219.23,
              销售底线: 1135,
              销售达标: 1243.6,
              销售挑战: 1353,
            },
          ],
        },
      ],
    });

    const card = result.cards[0];
    expect(card.title).toBe('全公司同口径 · 当月每日自动刷新');
    expect(card.formattedActual).toBe('1,219.2');
    expect(card.unitSuffix).toBe('万美元');
    expect(card.tierStatus).toBe('baseline');
    expect(card.badgeText).toBe('达底线');
    expect(card.tiers).toHaveLength(3);
    expect(card.tiers[1].progressText).toBe('98.0%');
  });
});
