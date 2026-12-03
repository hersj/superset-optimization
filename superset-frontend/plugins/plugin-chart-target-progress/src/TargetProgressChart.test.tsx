import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import TargetProgressChart from './TargetProgressChart';
import { TargetProgressCardItem } from './types';

function makeCard(idx: number, title: string): TargetProgressCardItem {
  return {
    id: `${title}-${idx}`,
    rawGroupValue: title,
    title,
    actualValue: 100 + idx * 10,
    formattedActual: `${100 + idx * 10}.0`,
    unitSuffix: '万美元',
    actualPct: 68,
    progressColor: '#94A9B8',
    tierStatus: 'baseline',
    tierLabel: '达底线',
    badgeText: '达底线',
    badgeTone: 'warning',
    gapTargetText: '-5.0 万美元',
    tiers: [
      {
        key: 'baseline',
        label: '底线',
        value: 90,
        formattedValue: '90.0',
        positionPct: 56,
        progressText: '111.1%',
        color: '#B6C3CE',
        textColor: '#8FA3B3',
      },
      {
        key: 'target',
        label: '达标',
        value: 110,
        formattedValue: '110.0',
        positionPct: 73,
        progressText: '90.9%',
        color: '#1E7A8C',
        textColor: '#1E7A8C',
      },
      {
        key: 'challenge',
        label: '挑战',
        value: 130,
        formattedValue: '130.0',
        positionPct: 90,
        progressText: '76.9%',
        color: '#C89B4F',
        textColor: '#C89B4F',
      },
    ],
  };
}

describe('TargetProgressChart component', () => {
  it('renders single card without redundant title when hideSingleTitle is true', () => {
    render(
      <TargetProgressChart
        width={400}
        height={220}
        isGrouped={false}
        displayMode="cards"
        cardsPerRow={1}
        hideSingleTitle
        defaultVisibleCount={0}
        hasExternalFilter={false}
        groupbyColumn={null}
        emitCrossFilters={false}
        selectedValues={[]}
        cards={[makeCard(0, '月度配送销售额')]}
      />,
    );

    expect(screen.queryByText('月度配送销售额')).toBeNull();
    expect(screen.getByTestId('tp-actual-月度配送销售额-0')).toHaveTextContent(
      '100.0',
    );
    expect(screen.getByTestId('tp-badge-月度配送销售额-0')).toHaveTextContent(
      '达底线',
    );
  });

  it('caps compact track list at defaultVisibleCount when unfiltered and expands on click', () => {
    const cards = ['香薰部', '极简部', '落1部', '台1部', '大EU部', 'BABY部', '壁LED部'].map(
      (name, idx) => makeCard(idx, name),
    );
    const setDataMask = jest.fn();

    render(
      <TargetProgressChart
        width={960}
        height={420}
        isGrouped
        displayMode="list"
        cardsPerRow={3}
        hideSingleTitle={false}
        defaultVisibleCount={5}
        hasExternalFilter={false}
        groupbyColumn="department_label"
        emitCrossFilters
        selectedValues={[]}
        setDataMask={setDataMask}
        cards={cards}
      />,
    );

    expect(screen.getByTestId('tp-track-list')).toBeInTheDocument();
    expect(screen.getByText('香薰部')).toBeInTheDocument();
    expect(screen.queryByText('BABY部')).toBeNull();

    fireEvent.click(screen.getByTestId('tp-expand-toggle'));
    expect(screen.getByText('BABY部')).toBeInTheDocument();

    // Clicking a row emits native Superset cross-filter
    fireEvent.click(screen.getByTestId('tp-row-香薰部-0'));
    expect(setDataMask).toHaveBeenCalledWith({
      extraFormData: {
        filters: [{ col: 'department_label', op: 'IN', val: ['香薰部'] }],
      },
      filterState: { value: ['香薰部'] },
    });
  });

  it('shows all filtered rows directly when external filter is active', () => {
    const cards = ['香薰部', '极简部'].map((name, idx) => makeCard(idx, name));
    render(
      <TargetProgressChart
        width={960}
        height={320}
        isGrouped
        displayMode="cards"
        cardsPerRow={3}
        hideSingleTitle={false}
        defaultVisibleCount={1}
        hasExternalFilter
        groupbyColumn="department_label"
        emitCrossFilters={false}
        selectedValues={[]}
        cards={cards}
      />,
    );

    expect(screen.getByTestId('tp-card-grid')).toBeInTheDocument();
    expect(screen.getByText('香薰部')).toBeInTheDocument();
    expect(screen.getByText('极简部')).toBeInTheDocument();
    expect(screen.queryByTestId('tp-expand-toggle')).toBeNull();
  });
});
