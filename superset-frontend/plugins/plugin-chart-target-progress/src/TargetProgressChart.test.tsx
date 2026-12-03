import React from 'react';
import { render, screen } from '@testing-library/react';
import TargetProgressChart from './TargetProgressChart';
import transformProps from './transformProps';

describe('TargetProgressChart component', () => {
  it('renders single card with track knob, 3 tier ticks, and formatted values', () => {
    const props = transformProps({
      width: 440,
      height: 190,
      hooks: {},
      filterState: {},
      formData: {
        card_title: '财年累计毛利率',
        value_format: '.2%',
        badge_prefix: '毛利同比 ',
        badge_format: '+,.1%',
        actual_metric: 'margin',
        baseline_metric: 'm_base',
        target_metric: 'm_target',
        challenge_metric: 'm_chal',
        badge_metric: 'yoy',
      },
      queriesData: [
        {
          data: [
            {
              margin: 0.0685,
              m_base: 0.08,
              m_target: 0.1,
              m_chal: 0.12,
              yoy: -0.2,
            },
          ],
        },
      ],
    } as any);

    render(<TargetProgressChart {...props} />);
    expect(screen.getByText('财年累计毛利率')).toBeTruthy();
    expect(screen.getByTestId('tp-actual-single').textContent).toBe('6.85%');
    expect(screen.getByTestId('tp-badge-single').textContent).toBe(
      '毛利同比 -20.0%',
    );
    expect(screen.getByTestId('tp-knob-single')).toBeTruthy();
    expect(screen.getByTestId('tp-tick-single-baseline')).toBeTruthy();
    expect(screen.getByTestId('tp-tick-single-target')).toBeTruthy();
    expect(screen.getByTestId('tp-tick-single-challenge')).toBeTruthy();
    expect(screen.getByText('85.6%')).toBeTruthy();
    expect(screen.getByText('68.5%')).toBeTruthy();
    expect(screen.getByText('57.1%')).toBeTruthy();
  });

  it('renders grouped card grid for multiple departments', () => {
    const props = transformProps({
      width: 1100,
      height: 600,
      hooks: {},
      filterState: {},
      formData: {
        groupby: ['department_label'],
        actual_metric: 'actual',
        target_metric: 'target',
        cards_per_row: '3',
        show_summary_card: true,
      },
      queriesData: [
        {
          data: [
            { department_label: '极简部', actual: 310, target: 290 },
            { department_label: '台1部', actual: 180, target: 200 },
          ],
        },
      ],
    } as any);

    render(<TargetProgressChart {...props} />);
    expect(screen.getByTestId('tp-card-grid')).toBeTruthy();
    expect(screen.getByText('合计（同口径）')).toBeTruthy();
    expect(screen.getByText('极简部')).toBeTruthy();
    expect(screen.getByText('台1部')).toBeTruthy();
  });
});
