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
import {
  InterceptType,
  PivotFacet,
  isMobile,
  isWindows,
  optimizeScrollXY,
  type SpreadSheet,
} from '@antv/s2';

export default class AccumulatingPivotFacet extends PivotFacet {
  private wheelFrameId: number | null = null;

  constructor(spreadsheet: SpreadSheet) {
    super(spreadsheet);
    const mobileWheel = this.onWheel;
    let deltaX = 0;
    let deltaY = 0;
    let offsetX = 0;
    let offsetY = 0;
    this.onWheel = event => {
      if (isMobile()) {
        mobileWheel(event);
        return;
      }
      let { deltaX: x, deltaY: y } = event;
      let { offsetX: wheelOffsetX, offsetY: wheelOffsetY } = event;
      if (event.shiftKey && isWindows()) {
        wheelOffsetX = wheelOffsetX - x + y;
        wheelOffsetY -= y;
        x = y;
        y = 0;
      }
      [x, y] = optimizeScrollXY(
        x,
        y,
        spreadsheet.options.interaction?.scrollSpeedRatio ?? {
          horizontal: 1,
          vertical: 1,
        },
      );
      if (
        !this.isScrollOverTheViewport({
          deltaX: x,
          deltaY: y,
          offsetX: wheelOffsetX,
          offsetY: wheelOffsetY,
        })
      ) {
        this.stopScrollChainingIfNeeded(event);
        return;
      }
      this.stopScrollChaining(event);
      spreadsheet.hideTooltip();
      spreadsheet.interaction.clearHoverTimer();
      spreadsheet.interaction.addIntercepts([InterceptType.HOVER]);
      deltaX += x;
      deltaY += y;
      offsetX = wheelOffsetX;
      offsetY = wheelOffsetY;
      if (this.wheelFrameId !== null) return;
      // S2 2.7 cancels the previous wheel frame; accumulate its distance instead.
      this.wheelFrameId = requestAnimationFrame(() => {
        this.wheelFrameId = null;
        const { scrollX, scrollY, rowHeaderScrollX } = this.getScrollOffset();
        if (deltaX) {
          this.showHorizontalScrollBar();
          this.updateHorizontalRowScrollOffset({
            offsetX,
            offsetY,
            offset: rowHeaderScrollX + deltaX,
          });
          this.updateHorizontalScrollOffset({
            offsetX,
            offsetY,
            offset: scrollX + deltaX,
          });
        }
        if (deltaY) {
          this.showVerticalScrollBar();
          this.vScrollBar?.emitScrollChange(scrollY + deltaY);
        }
        deltaX = 0;
        deltaY = 0;
      });
    };
    if (!isMobile()) {
      const canvas = spreadsheet.getCanvasElement();
      canvas?.removeEventListener('wheel', mobileWheel);
      canvas?.addEventListener('wheel', this.onWheel);
    }
  }

  destroy() {
    if (this.wheelFrameId !== null) cancelAnimationFrame(this.wheelFrameId);
    super.destroy();
  }
}
