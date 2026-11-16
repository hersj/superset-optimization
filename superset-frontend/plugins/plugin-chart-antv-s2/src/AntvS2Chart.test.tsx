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
import { PivotSheet, type S2DataConfig } from '@antv/s2';
import { render, waitFor } from '@testing-library/react';
import AntvS2Chart from './AntvS2Chart';

jest.mock('@apache-superset/core/theme', () => {
  const theme = {
    colorBgContainer: '#fff',
    colorText: '#222',
    fontFamily: 'Arial',
    colorFillAlter: '#eee',
  };
  return { useTheme: () => theme };
});
jest.mock('./AccumulatingPivotFacet', () => ({
  __esModule: true,
  default: class {},
}));
jest.mock('@antv/s2', () => ({
  setLang: jest.fn(),
  PivotSheet: jest.fn().mockImplementation(() => ({
    setDataCfg: jest.fn(),
    setOptions: jest.fn(),
    changeSheetSize: jest.fn(),
    setThemeCfg: jest.fn(),
    render: jest.fn(() => Promise.resolve()),
    destroy: jest.fn(),
  })),
}));

test('resizing, sorting and callback changes update the existing sheet without stale handlers or unnecessary data reloads', async () => {
  const data: S2DataConfig = {
    fields: { rows: ['lt'], columns: [], values: ['sales'] },
    data: [{ lt: 'A', sales: 100 }],
  };
  const cleanup = jest.fn();
  const ready = jest.fn(() => cleanup);
  const props = {
    width: 800,
    height: 600,
    tree: true,
    dataConfig: data,
    onReady: ready,
  };
  const { rerender, unmount } = render(<AntvS2Chart {...props} />);
  const instance = jest.mocked(PivotSheet).mock.results[0].value as PivotSheet;
  await waitFor(() => expect(instance.render).toHaveBeenCalledTimes(1));
  expect(PivotSheet).toHaveBeenCalledWith(expect.any(HTMLDivElement), data, {
    width: 800,
    height: 600,
  });
  expect(instance.setDataCfg).toHaveBeenCalledWith(data, true);
  rerender(<AntvS2Chart {...props} width={1000} />);
  expect(PivotSheet).toHaveBeenCalledTimes(1);
  expect(instance.destroy).not.toHaveBeenCalled();
  expect(instance.changeSheetSize).toHaveBeenLastCalledWith(1000, 600);
  expect(instance.setDataCfg).toHaveBeenCalledTimes(1);
  expect(instance.render).toHaveBeenLastCalledWith({ reloadData: false });
  const nextCleanup = jest.fn();
  const nextReady = jest.fn(() => nextCleanup);
  const sorted = { ...data, data: [...data.data].reverse() };
  rerender(<AntvS2Chart {...props} dataConfig={sorted} onReady={nextReady} />);
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(nextReady).toHaveBeenCalledWith(instance);
  expect(instance.setDataCfg).toHaveBeenLastCalledWith(sorted, true);
  expect(instance.render).toHaveBeenLastCalledWith({ reloadData: true });
  unmount();
  expect(nextCleanup).toHaveBeenCalledTimes(1);
  expect(instance.destroy).toHaveBeenCalledTimes(1);
});
