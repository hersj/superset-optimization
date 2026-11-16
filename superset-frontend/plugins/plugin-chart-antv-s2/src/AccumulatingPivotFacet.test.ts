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
import { isWindows, type SpreadSheet } from '@antv/s2';
import AccumulatingPivotFacet from './AccumulatingPivotFacet';

jest.mock('@antv/s2', () => ({
  InterceptType: { HOVER: 'hover' },
  isMobile: () => false,
  isWindows: jest.fn(() => false),
  optimizeScrollXY: (x: number, y: number) => [x, y],
  PivotFacet: class {
    onWheel = jest.fn();

    isScrollOverTheViewport = jest.fn(() => true);

    stopScrollChaining = jest.fn();

    stopScrollChainingIfNeeded = jest.fn();

    getScrollOffset = () => ({
      scrollX: 100,
      scrollY: 200,
      rowHeaderScrollX: 0,
    });

    showHorizontalScrollBar = jest.fn();

    showVerticalScrollBar = jest.fn();

    updateHorizontalRowScrollOffset = jest.fn();

    updateHorizontalScrollOffset = jest.fn();

    destroy() {}
  },
}));

test('every wheel delta is applied once, with one draw per frame and immediate direction reversals', () => {
  let frame: FrameRequestCallback = () => {};
  const request = jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation(cb => {
      frame = cb;
      return 1;
    });
  const cancel = jest
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation(() => {});
  const canvas = document.createElement('canvas');
  const sheet = {
    getCanvasElement: () => canvas,
    options: {
      interaction: { scrollSpeedRatio: { horizontal: 1, vertical: 1 } },
    },
    hideTooltip: jest.fn(),
    interaction: { clearHoverTimer: jest.fn(), addIntercepts: jest.fn() },
  } as unknown as SpreadSheet;
  const facet = new AccumulatingPivotFacet(sheet);
  const vertical = jest.fn();
  Object.assign(facet, { vScrollBar: { emitScrollChange: vertical } });
  const wheel = (deltaX: number, deltaY: number, shiftKey = false) => {
    const event = new WheelEvent('wheel', { deltaX, deltaY, shiftKey });
    Object.defineProperties(event, {
      offsetX: { value: 500 },
      offsetY: { value: 200 },
    });
    canvas.dispatchEvent(event);
  };
  wheel(0, 10);
  wheel(0, 10);
  wheel(0, 40);
  expect(request).toHaveBeenCalledTimes(1);
  expect(vertical).not.toHaveBeenCalled();
  frame(0);
  expect(vertical).toHaveBeenLastCalledWith(260);
  wheel(-15, 0);
  wheel(-10, 0);
  frame(16);
  expect(facet.updateHorizontalScrollOffset).toHaveBeenLastCalledWith({
    offset: 75,
    offsetX: 500,
    offsetY: 200,
  });
  wheel(5, 0);
  frame(32);
  expect(facet.updateHorizontalScrollOffset).toHaveBeenLastCalledWith({
    offset: 105,
    offsetX: 500,
    offsetY: 200,
  });
  jest.mocked(isWindows).mockReturnValue(true);
  wheel(3, 20, true);
  expect(facet.isScrollOverTheViewport).toHaveBeenLastCalledWith({
    deltaX: 20,
    deltaY: 0,
    offsetX: 517,
    offsetY: 180,
  });
  frame(48);
  expect(facet.updateHorizontalScrollOffset).toHaveBeenLastCalledWith({
    offset: 120,
    offsetX: 517,
    offsetY: 180,
  });
  jest.mocked(isWindows).mockReturnValue(false);
  wheel(0, 10);
  facet.destroy();
  expect(cancel).toHaveBeenCalledWith(1);
  request.mockRestore();
  cancel.mockRestore();
});
