/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import { render, fireEvent } from 'spec/helpers/testing-library';
import type { DataMaskStateWithId } from '@superset-ui/core';
import { FilterBarOrientation } from 'src/dashboard/types';
import { useFilterControlFactory } from './useFilterControlFactory';

const mockRender = jest.fn();
const mockFilters = {
  a: { id: 'a', name: 'A', filterType: 'filter_select', targets: [] },
  b: { id: 'b', name: 'B', filterType: 'filter_select', targets: [] },
};
jest.mock('./state', () => ({ useFilters: () => mockFilters }));
jest.mock('./FilterControls/FilterControl', () => {
  const { memo, createElement } = jest.requireActual('react');
  return {
    __esModule: true,
    default: memo(
      (props: { filter: { id: string }; onClearAllComplete: () => void }) => {
        mockRender(props.filter.id);
        return createElement(
          'button',
          { type: 'button', onClick: props.onClearAllComplete },
          props.filter.id,
        );
      },
    ),
  };
});
const change = jest.fn();
const cleared = jest.fn();
function Harness({ masks }: { masks: DataMaskStateWithId }) {
  const { filterControlFactory: control } = useFilterControlFactory(
    masks,
    change,
    undefined,
    cleared,
  );
  return (
    <>
      {control(0, FilterBarOrientation.Vertical, false)}
      {control(1, FilterBarOrientation.Vertical, false)}
    </>
  );
}
test('typing only updates the active control while query changes still reach other dependencies', () => {
  const initial: DataMaskStateWithId = {
    a: {
      id: 'a',
      extraFormData: {},
      filterState: {},
      ownState: { search: '' },
    },
    b: { id: 'b', extraFormData: {}, filterState: {} },
  };
  const view = render(<Harness masks={initial} />);
  mockRender.mockClear();
  const typed = { ...initial, a: { ...initial.a, ownState: { search: 'LT' } } };
  view.rerender(<Harness masks={typed} />);
  expect(mockRender.mock.calls.map(call => call[0])).toEqual(['a']);
  mockRender.mockClear();
  view.rerender(
    <Harness
      masks={{
        ...typed,
        a: {
          ...typed.a,
          extraFormData: { filters: [{ col: 'lt', op: 'IN', val: ['LT'] }] },
        },
      }}
    />,
  );
  expect(mockRender.mock.calls.map(call => call[0])).toEqual(['a', 'b']);
  fireEvent.click(view.getByRole('button', { name: 'b' }));
  expect(cleared).toHaveBeenLastCalledWith('b');
});
