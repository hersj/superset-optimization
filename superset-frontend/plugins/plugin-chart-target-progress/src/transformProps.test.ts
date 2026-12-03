import transformProps from './transformProps';

describe('plugin-chart-target-progress transformProps', () => {
  const baseProps = {
    width: 960,
    height: 360,
    hooks: {},
    filterState: {},
  } as any;

  it('transforms single KPI card with smart scale and optional badge metric', () => {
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
    expect(card.actualPct!).toBeLessThan(card.tiers[0].positionPct);
    expect(card.tiers[1].positionPct - card.tiers[0].positionPct).toBeGreaterThanOrEqual(8);
    expect(card.tiers[2].positionPct - card.tiers[1].positionPct).toBeGreaterThanOrEqual(8);
  });

  it('keeps close tiers well-separated in smart scale mode (no tick collision)', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        scale_mode: 'smart',
        actual_metric: 'actual',
        baseline_metric: 'base',
        target_metric: 'target',
        challenge_metric: 'chall',
      },
      queriesData: [
        { data: [{ actual: 152, base: 165, target: 170, chall: 180 }] },
      ],
    });

    const card = result.cards[0];
    expect(card.tiers[0].positionPct).toBe(56);
    expect(card.tiers[2].positionPct).toBe(90);
    expect(card.tiers[1].positionPct - card.tiers[0].positionPct).toBeGreaterThanOrEqual(8.5);
    expect(card.actualPct!).toBeLessThan(card.tiers[0].positionPct);
  });

  it('uses signed deltas consistently across all 3 tiers when any target is <= 0', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        groupby: ['department_label'],
        unit_suffix: '万美元',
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
              actual_profit: -2.5,
              base_profit: -10,
              target_profit: -8,
              challenge_profit: 4,
            },
          ],
        },
      ],
    });

    const card = result.cards[0];
    expect(card.tierStatus).toBe('target');
    expect(card.badgeText).toBe('已达标');
    // All 3 tiers consistently use signed 万 delta (no mixed % on positive challenge tier)
    expect(card.tiers.map(t => t.progressText)).toEqual([
      '+7.5万',
      '+5.5万',
      '-6.5万',
    ]);
    expect(card.actualPct!).toBeGreaterThan(card.tiers[1].positionPct);
    expect(card.actualPct!).toBeLessThan(card.tiers[2].positionPct);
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

  it('supports camelCased Superset ChartProps.formData and filter detection', () => {
    const result = transformProps({
      ...baseProps,
      formData: {
        groupby: ['department_label'],
        displayMode: 'list',
        scaleMode: 'smart',
        hideSingleTitle: true,
        defaultVisibleCount: '5',
        unitSuffix: '万美元',
        valueFormat: ',.1f',
        showTierBadge: true,
        actualMetric: { expressionType: 'SQL', label: '实际销售额', sqlExpression: 'SUM(a)' },
        baselineMetric: { expressionType: 'SQL', label: '销售底线', sqlExpression: 'SUM(b)' },
        targetMetric: { expressionType: 'SQL', label: '销售达标', sqlExpression: 'SUM(t)' },
        challengeMetric: { expressionType: 'SQL', label: '销售挑战', sqlExpression: 'SUM(c)' },
        extraFormData: {
          filters: [{ col: 'department_label', op: 'IN', val: ['香薰部'] }],
        },
      },
      queriesData: [
        {
          data: [
            {
              department_label: '香薰部',
              实际销售额: 273.4,
              销售底线: 260,
              销售达标: 280,
              销售挑战: 300,
            },
          ],
        },
      ],
    });

    expect(result.displayMode).toBe('list');
    expect(result.hasExternalFilter).toBe(true);
    expect(result.groupbyColumn).toBe('department_label');
    expect(result.cards[0].formattedActual).toBe('273.4');
    expect(result.cards[0].tierStatus).toBe('baseline');
  });
});
