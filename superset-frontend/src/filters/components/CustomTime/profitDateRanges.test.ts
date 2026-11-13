import {
  getProfitComparisonRanges,
  getProfitDataEndDate,
  getProfitFiscalYearRange,
  getProfitPresetRange,
} from './profitDateRanges';

describe('profitDateRanges', () => {
  const now = new Date('2026-07-02T10:00:00+08:00');

  test('caps the profit data calendar at T-2', () => {
    expect(getProfitDataEndDate(now)).toBe('2026-06-30');
  });

  test('same-day BSR keeps Shanghai day boundaries without changing profit defaults', () => {
    const boundary = new Date('2026-10-22T16:00:00Z');
    expect(getProfitDataEndDate(boundary, 0)).toBe('2026-10-23');
    expect(getProfitDataEndDate('2026-10-22T15:59:59Z', 0)).toBe('2026-10-22');
    expect(getProfitDataEndDate(boundary)).toBe('2026-10-21');
    expect(getProfitPresetRange('last_7d', boundary, 0)?.timeRange).toBe(
      '2026-10-17 : 2026-10-24',
    );
    expect(getProfitPresetRange('this_month', now, 0)?.timeRange).toBe(
      '2026-07-01 : 2026-07-03',
    );
  });

  test('uses the profit data month for 本月 instead of the real calendar month', () => {
    expect(getProfitPresetRange('this_month', now)).toEqual({
      timeRange: '2026-06-01 : 2026-07-01',
      label: '本月',
    });
  });

  test('uses the profit data year through the available data day for 本年', () => {
    expect(getProfitPresetRange('this_year', now)).toEqual({
      timeRange: '2026-01-01 : 2026-07-01',
      label: '本年',
    });
  });

  test.each([
    [
      '2026-01-02T10:00:00+08:00',
      'last_year',
      '2024-01-01 : 2025-01-01',
      '去年',
    ],
    [
      '2026-11-13T10:00:00+08:00',
      'last_year',
      '2025-01-01 : 2026-01-01',
      '去年',
    ],
    [
      '2026-11-13T10:00:00+08:00',
      'last_month',
      '2026-10-01 : 2026-11-01',
      '上月',
    ],
    [
      '2026-01-13T10:00:00+08:00',
      'last_month',
      '2025-12-01 : 2026-01-01',
      '上月',
    ],
    [
      '2026-11-13T10:00:00+08:00',
      'this_quarter',
      '2026-10-01 : 2026-11-12',
      '本季度',
    ],
    [
      '2026-04-02T10:00:00+08:00',
      'this_quarter',
      '2026-01-01 : 2026-04-01',
      '本季度',
    ],
  ])(
    'resolves %s %s against the available data calendar',
    (clock, key, timeRange, label) => {
      expect(getProfitPresetRange(key, new Date(clock))).toEqual({
        timeRange,
        label,
      });
    },
  );

  test('uses April 1 through March 30 for 本财年', () => {
    expect(getProfitPresetRange('this_fiscal_year', now)).toEqual({
      timeRange: '2026-04-01 : 2027-03-31',
      label: '本财年',
    });
  });

  test('keeps January and March in the previous fiscal-year start', () => {
    expect(
      getProfitPresetRange(
        'this_fiscal_year',
        new Date('2026-02-02T10:00:00+08:00'),
      ),
    ).toEqual({
      timeRange: '2025-04-01 : 2026-03-31',
      label: '本财年',
    });
  });

  test('builds a selectable historical fiscal year range', () => {
    expect(getProfitFiscalYearRange(2025)).toEqual({
      timeRange: '2025-04-01 : 2026-03-31',
      label: '2025财年',
    });
  });

  test('builds a continuous range across selected fiscal years', () => {
    expect(getProfitFiscalYearRange(2024, 2025)).toEqual({
      timeRange: '2024-04-01 : 2026-03-31',
      label: '2024-2025财年',
    });
  });

  test('builds recent ranges ending on the available profit day inclusively', () => {
    expect(getProfitPresetRange('last_7d', now)).toEqual({
      timeRange: '2026-06-24 : 2026-07-01',
      label: '近7天',
    });
  });

  test('computes previous-window and prior-year ranges for a selected 5 day range', () => {
    expect(getProfitComparisonRanges('2026-06-26 : 2026-07-01')).toEqual({
      previousRange: '2026-06-21 : 2026-06-26',
      yearRange: '2025-06-26 : 2025-07-01',
    });
  });

  test('returns null comparison ranges for relative Superset time ranges', () => {
    expect(getProfitComparisonRanges('Last 7 days')).toBeNull();
  });
});

test('uses the latest available table date while retaining the profit safety cap', () => {
  const clock = new Date('2026-10-29T10:00:00+08:00');
  expect(getProfitDataEndDate(clock, 2, '2026-10-20')).toBe('2026-10-20');
  expect(getProfitDataEndDate(clock, 2, '2026-10-29')).toBe('2026-10-27');
  expect(getProfitPresetRange('this_month', clock, 2, '2026-09-01')).toEqual({
    label: '本月',
    timeRange: '2026-09-01 : 2026-09-02',
  });
});
