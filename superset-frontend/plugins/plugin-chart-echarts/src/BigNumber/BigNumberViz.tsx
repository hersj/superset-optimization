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
import { useState, useEffect, useRef, MouseEvent } from 'react';
import { t } from '@apache-superset/core/translation';
import {
  getNumberFormatter,
  getTimeFormatter,
  SMART_DATE_VERBOSE_ID,
  computeMaxFontSize,
  BRAND_COLOR,
  BinaryQueryObjectFilterClause,
  DTTM_ALIAS,
} from '@superset-ui/core';
import { styled, useTheme } from '@apache-superset/core/theme';
import Echart from '../components/Echart';
import { BigNumberVizProps } from './types';
import { EventHandlers } from '../types';

const defaultNumberFormatter = getNumberFormatter();

const compactCurrencySpacing = (value: string) =>
  value.replace(/^([+-]?)\$\s+/, '$1$');

const getComparisonTone = (value: string) =>
  value.startsWith('+')
    ? 'is-positive'
    : value.startsWith('-') ||
        value.includes(' -') ||
        /^[^\d+\-\s]+-/.test(value)
      ? 'is-negative'
      : 'is-baseline';

const parseStructuredComparison = (lines: string[]) => {
  if (lines.length !== 3) return null;
  const map = new Map<string, string>();
  lines.forEach(line => {
    const idx = line.indexOf(' ');
    if (idx > 0) {
      map.set(line.slice(0, idx), compactCurrencySpacing(line.slice(idx + 1)));
    }
  });
  const baseline = map.get('对比值');
  const delta = map.get('差额');
  const rate = map.get('变化率');
  if (!baseline || !delta || !rate) return null;
  return { baseline, delta, rate };
};

const PROPORTION = {
  // text size: proportion of the chart container sans trendline
  METRIC_NAME: 0.125,
  KICKER: 0.1,
  HEADER: 0.3,
  SUBHEADER: 0.125,
  // trendline size: proportion of the whole chart container
  TRENDLINE: 0.3,
};

function BigNumberVis({
  className = '',
  headerFormatter = defaultNumberFormatter,
  formatTime = getTimeFormatter(SMART_DATE_VERBOSE_ID),
  headerFontSize = PROPORTION.HEADER,
  kickerFontSize = PROPORTION.KICKER,
  metricNameFontSize = PROPORTION.METRIC_NAME,
  showMetricName = true,
  mainColor = BRAND_COLOR,
  showTimestamp = false,
  showTrendLine = false,
  startYAxisAtZero = true,
  subheader = '',
  subheaderFontSize = PROPORTION.SUBHEADER,
  subtitleFontSize = PROPORTION.SUBHEADER,
  timeRangeFixed = false,
  ...props
}: BigNumberVizProps) {
  const theme = useTheme();

  const customComparison = Boolean(props.subtitleTooltip);
  const textHeight =
    props.height * (showTrendLine ? 1 - PROPORTION.TRENDLINE : 1);
  const metricVisible = showMetricName && Boolean(props.metricName);
  const kickerVisible = showTimestamp && props.timestamp != null;
  const comparisonLines =
    customComparison && subheader ? subheader.split('\n') : [];
  const structuredComparison = parseStructuredComparison(comparisonLines);
  const comparisonHeight = structuredComparison
    ? 20
    : comparisonLines.length * 16;
  const comparisonGap = structuredComparison ? 8 : 4;
  const extraTextRows = Number(metricVisible) + Number(kickerVisible);
  // Keep readable stat row; use the remaining budget for the main value.
  const customHeaderHeight = Math.max(
    16,
    Math.min(
      Math.floor(headerFontSize * textHeight),
      textHeight -
        comparisonHeight -
        extraTextRows * 16 -
        (extraTextRows + 1) * comparisonGap,
    ),
  );

  // Convert state to hooks
  const [elementsRendered, setElementsRendered] = useState(false);

  // Create refs for each component to measure heights
  const metricNameRef = useRef<HTMLDivElement>(null);
  const kickerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const subheaderRef = useRef<HTMLDivElement>(null);
  const subtitleRef = useRef<HTMLDivElement>(null);

  // Convert componentDidMount
  useEffect(() => {
    // Wait for elements to render and then calculate heights
    const timeout = setTimeout(() => {
      setElementsRendered(true);
    }, 0);
    return () => clearTimeout(timeout);
  }, []);

  // Convert componentDidUpdate - trigger re-render when height or trendline changes
  useEffect(() => {
    // Re-render when height or showTrendLine changes
  }, [props.height, showTrendLine]);

  const getClassName = () => {
    const names = `superset-legacy-chart-big-number ${className} ${
      props.bigNumberFallback ? 'is-fallback-value' : ''
    } ${customComparison ? 'custom-period-comparison' : ''}`;
    if (showTrendLine) return names;
    return `${names} no-trendline`;
  };

  const createTemporaryContainer = () => {
    const container = document.createElement('div');
    container.className = getClassName();
    container.style.position = 'absolute'; // so it won't disrupt page layout
    container.style.opacity = '0'; // and not visible
    return container;
  };

  const renderFallbackWarning = () => {
    const { bigNumberFallback } = props;
    if (!formatTime || !bigNumberFallback || showTimestamp) return null;
    return (
      <span
        className="alert alert-warning"
        role="alert"
        title={t(
          `Last available value seen on %s`,
          formatTime(bigNumberFallback[0]),
        )}
      >
        {t('Not up to date')}
      </span>
    );
  };

  const renderMetricName = (availableHeight: number) => {
    const maxHeight = customComparison ? 16 : availableHeight;
    const { metricName, width } = props;
    if (!showMetricName || !metricName) return null;

    const text = metricName;

    const container = createTemporaryContainer();
    document.body.append(container);
    const fontSize = computeMaxFontSize({
      text,
      maxWidth: width,
      maxHeight,
      className: 'metric-name',
      container,
    });
    container.remove();

    return (
      <div
        ref={metricNameRef}
        className="metric-name"
        style={{
          fontSize: customComparison ? 12 : fontSize,
          height: customComparison ? 16 : 'auto',
          ...(customComparison
            ? { lineHeight: '16px', margin: 0, padding: 0, flexShrink: 0 }
            : {}),
        }}
      >
        {text}
      </div>
    );
  };

  const renderKicker = (availableHeight: number) => {
    const maxHeight = customComparison ? 16 : availableHeight;
    const { timestamp, width } = props;
    if (
      !formatTime ||
      !showTimestamp ||
      typeof timestamp === 'string' ||
      typeof timestamp === 'bigint' ||
      typeof timestamp === 'boolean'
    )
      return null;

    const text = timestamp === null ? '' : formatTime(timestamp);

    const container = createTemporaryContainer();
    document.body.append(container);
    const fontSize = computeMaxFontSize({
      text,
      maxWidth: width,
      maxHeight,
      className: 'kicker',
      container,
    });
    container.remove();

    return (
      <div
        ref={kickerRef}
        className="kicker"
        style={{
          fontSize: customComparison ? 12 : fontSize,
          height: customComparison ? 16 : 'auto',
          ...(customComparison
            ? { lineHeight: '16px', margin: 0, padding: 0, flexShrink: 0 }
            : {}),
        }}
      >
        {text}
      </div>
    );
  };

  const renderHeader = (availableHeight: number) => {
    const maxHeight = customComparison ? customHeaderHeight : availableHeight;
    const { bigNumber, width, colorThresholdFormatters, onContextMenu } = props;
    // Format bigNumber based on its type: null/undefined -> "No data", number -> format, else -> string
    let text: string;
    if (bigNumber === null || bigNumber === undefined) {
      text = t('No data');
    } else if (typeof bigNumber === 'number') {
      text = compactCurrencySpacing(headerFormatter(bigNumber));
    } else {
      // For string/boolean/Date values, convert to number if possible, else show as string
      const numValue = Number(bigNumber);
      text = Number.isNaN(numValue)
        ? String(bigNumber)
        : compactCurrencySpacing(headerFormatter(numValue));
    }

    const hasThresholdColorFormatter =
      Array.isArray(colorThresholdFormatters) &&
      colorThresholdFormatters.length > 0;

    let numberColor;
    if (hasThresholdColorFormatter) {
      colorThresholdFormatters!.forEach(formatter => {
        const formatterResult = bigNumber
          ? formatter.getColorFromValue(bigNumber as number)
          : false;
        if (formatterResult) {
          numberColor = formatterResult;
        }
      });
    } else {
      numberColor = theme.colorText;
    }

    const container = createTemporaryContainer();
    document.body.append(container);
    const measuredFontSize = computeMaxFontSize({
      text,
      maxWidth: customComparison ? width : width * 0.9,
      maxHeight,
      className: 'header-line',
      container,
    });
    container.remove();
    const fontSize = customComparison
      ? Math.max(12, Math.min(measuredFontSize, maxHeight - 4))
      : measuredFontSize;

    const handleContextMenu = (e: MouseEvent<HTMLDivElement>) => {
      if (onContextMenu) {
        e.preventDefault();
        onContextMenu(e.nativeEvent.clientX, e.nativeEvent.clientY);
      }
    };

    return (
      <div
        ref={headerRef}
        className="header-line"
        style={{
          display: 'flex',
          alignItems: 'center',
          fontSize,
          height: customComparison ? maxHeight : 'auto',
          ...(customComparison
            ? {
                lineHeight: `${maxHeight}px`,
                margin: 0,
                padding: 0,
                flexShrink: 0,
              }
            : {}),
          color: numberColor,
        }}
        onContextMenu={handleContextMenu}
      >
        {text}
      </div>
    );
  };

  const rendermetricComparisonSummary = (availableHeight: number) => {
    const { width } = props;
    const text = subheader;
    if (!text) return null;
    if (customComparison) {
      if (structuredComparison) {
        const { baseline, delta, rate } = structuredComparison;
        const primaryValue = rate !== '—' ? rate : delta;
        const primaryTone = getComparisonTone(primaryValue);
        const tooltipText = [
          props.subtitleTooltip,
          `对比值 ${baseline} · 差额 ${delta} · 变化率 ${rate}`,
        ]
          .filter(Boolean)
          .join('\n');
        return (
          <div
            ref={subheaderRef}
            className="subheader-line comparison-inline-summary"
            title={tooltipText}
            style={{
              fontSize: 12.5,
              height: comparisonHeight,
              width: '100%',
              margin: 0,
              padding: 0,
              flexShrink: 0,
            }}
          >
            <span className={`comparison-stat-primary ${primaryTone}`}>
              {primaryValue}
            </span>
            <span className="comparison-stat-context">
              <span>对比 {baseline}</span>
              {rate !== '—' && delta !== '—' && (
                <>
                  <span className="comparison-stat-sep">·</span>
                  <span>{delta}</span>
                </>
              )}
            </span>
          </div>
        );
      }
      return (
        <div
          ref={subheaderRef}
          className="subheader-line"
          title={props.subtitleTooltip}
          style={{
            fontSize: 12,
            height: comparisonHeight,
            width: '100%',
            margin: 0,
            padding: 0,
            flexShrink: 0,
          }}
        >
          {comparisonLines.map(line => {
            const sepIndex = line.indexOf(' ');
            const label = sepIndex > 0 ? line.slice(0, sepIndex) : '';
            const value =
              sepIndex > 0 ? compactCurrencySpacing(line.slice(sepIndex + 1)) : line;
            const isDeltaMetric = label === '差额' || label === '变化率';
            const toneClass = isDeltaMetric
              ? getComparisonTone(value)
              : 'is-baseline';
            return (
              <div
                key={line}
                className="comparison-stat-line"
                style={{ whiteSpace: 'nowrap', lineHeight: '16px' }}
              >
                {label ? (
                  <>
                    <span className="comparison-stat-label">{label}</span>{' '}
                    <span className={`comparison-stat-value ${toneClass}`}>
                      {value}
                    </span>
                  </>
                ) : (
                  line
                )}
              </div>
            );
          })}
        </div>
      );
    }
    const container = createTemporaryContainer();
    document.body.append(container);
    let fontSize;
    try {
      fontSize = computeMaxFontSize({
        text,
        maxWidth: width * 0.9,
        maxHeight: availableHeight,
        className: 'subheader-line',
        container,
      });
    } finally {
      container.remove();
    }
    return (
      <div
        ref={subheaderRef}
        className="subheader-line"
        style={{ fontSize, height: availableHeight }}
      >
        {text}
      </div>
    );
  };

  const renderSubtitle = (availableHeight: number) => {
    if (customComparison) return null;
    const maxHeight = availableHeight;
    const { subtitle, width, bigNumber, bigNumberFallback } = props;
    let fontSize = 0;

    const NO_DATA_OR_HASNT_LANDED = t(
      'No data after filtering or data is NULL for the latest time record',
    );
    const NO_DATA = t(
      'Try applying different filters or ensuring your datasource has data',
    );

    let text = subtitle;
    if (bigNumber === null) {
      text =
        subtitle || (bigNumberFallback ? NO_DATA : NO_DATA_OR_HASNT_LANDED);
    }

    if (text) {
      const container = createTemporaryContainer();
      document.body.append(container);
      fontSize = computeMaxFontSize({
        text,
        maxWidth: width * 0.9,
        maxHeight,
        className: 'subtitle-line',
        container,
      });
      container.remove();

      return (
        <>
          <div
            ref={subtitleRef}
            className="subtitle-line subheader-line"
            title={props.subtitleTooltip}
            style={{
              fontSize: `${fontSize}px`,
              height: maxHeight,
            }}
          >
            {text}
          </div>
        </>
      );
    }
    return null;
  };

  const renderTrendline = (maxHeight: number) => {
    const {
      width,
      trendLineData,
      echartOptions,
      refs,
      onContextMenu,
      formData,
      xValueFormatter,
    } = props;

    // if can't find any non-null values, no point rendering the trendline
    if (!trendLineData?.some(d => d[1] !== null)) {
      return null;
    }

    const eventHandlers: EventHandlers = {
      contextmenu: eventParams => {
        if (onContextMenu) {
          eventParams.event.stop();
          const { data } = eventParams;
          if (data) {
            const pointerEvent = eventParams.event.event;
            const drillToDetailFilters: BinaryQueryObjectFilterClause[] = [];
            drillToDetailFilters.push({
              col:
                formData?.xAxis === DTTM_ALIAS
                  ? formData?.granularitySqla
                  : formData?.xAxis,
              grain: formData?.timeGrainSqla,
              op: '==',
              val: data[0],
              formattedVal: xValueFormatter?.(data[0]),
            });
            onContextMenu(pointerEvent.clientX, pointerEvent.clientY, {
              drillToDetail: drillToDetailFilters,
            });
          }
        }
      },
    };

    return (
      echartOptions && (
        <Echart
          refs={refs}
          width={Math.floor(width)}
          height={maxHeight}
          echartOptions={echartOptions}
          eventHandlers={eventHandlers}
          vizType={formData?.vizType}
        />
      )
    );
  };

  const getTotalElementsHeight = () => {
    const marginPerElement = customComparison ? comparisonGap : 8; // custom flex gap versus ordinary bottom margin

    const refs = [
      metricNameRef,
      kickerRef,
      headerRef,
      subheaderRef,
      subtitleRef,
    ];

    // Filter refs to only those with a current element
    const visibleRefs = refs.filter(ref => ref.current);

    const totalHeight = visibleRefs.reduce((sum, ref, index) => {
      const height = ref.current?.offsetHeight || 0;
      const margin = index < visibleRefs.length - 1 ? marginPerElement : 0;
      return sum + height + margin;
    }, 0);

    return totalHeight;
  };

  const shouldApplyOverflow = (availableHeight: number) => {
    if (!elementsRendered) return false;
    const totalHeight = getTotalElementsHeight();
    return totalHeight > availableHeight;
  };

  const { height } = props;
  const componentClassName = getClassName();

  if (showTrendLine) {
    const chartHeight = Math.floor(PROPORTION.TRENDLINE * height);
    const allTextHeight = height - chartHeight;
    const overflow = shouldApplyOverflow(allTextHeight);

    return (
      <div
        className={componentClassName}
        title={props.subtitleTooltip}
        style={customComparison ? { width: '100%' } : undefined}
      >
        <div
          className="text-container"
          style={{
            height: allTextHeight,
            ...(customComparison
              ? { width: '100%', gap: comparisonGap, flexShrink: 0 }
              : {}),
            ...(overflow
              ? {
                  display: customComparison ? 'flex' : 'block',
                  boxSizing: 'border-box',
                  overflowX: 'hidden',
                  overflowY: 'auto',
                  width: '100%',
                }
              : {}),
          }}
        >
          {renderFallbackWarning()}
          {renderMetricName(
            Math.ceil(
              (metricNameFontSize || 0) * (1 - PROPORTION.TRENDLINE) * height,
            ),
          )}
          {renderKicker(
            Math.ceil(
              (kickerFontSize || 0) * (1 - PROPORTION.TRENDLINE) * height,
            ),
          )}
          {renderHeader(
            Math.ceil(headerFontSize * (1 - PROPORTION.TRENDLINE) * height),
          )}
          {rendermetricComparisonSummary(
            Math.ceil(subheaderFontSize * (1 - PROPORTION.TRENDLINE) * height),
          )}
          {renderSubtitle(
            Math.ceil(subtitleFontSize * (1 - PROPORTION.TRENDLINE) * height),
          )}
        </div>
        {renderTrendline(chartHeight)}
      </div>
    );
  }
  const overflow = shouldApplyOverflow(height);
  return (
    <div
      className={componentClassName}
      title={props.subtitleTooltip}
      style={{
        height,
        ...(customComparison ? { width: '100%' } : {}),
        ...(overflow
          ? {
              display: customComparison ? 'flex' : 'block',
              boxSizing: 'border-box',
              overflowX: 'hidden',
              overflowY: 'auto',
              width: '100%',
            }
          : {}),
      }}
    >
      <div
        className="text-container"
        style={
          customComparison
            ? { width: '100%', gap: comparisonGap, flexShrink: 0 }
            : undefined
        }
      >
        {renderFallbackWarning()}
        {renderMetricName((metricNameFontSize || 0) * height)}
        {renderKicker((kickerFontSize || 0) * height)}
        {renderHeader(Math.ceil(headerFontSize * height))}
        {rendermetricComparisonSummary(Math.ceil(subheaderFontSize * height))}
        {renderSubtitle(Math.ceil(subtitleFontSize * height))}
      </div>
    </div>
  );
}

const StyledBigNumberVis = styled(BigNumberVis)`
  ${({ theme }) => `
    font-family: ${theme.fontFamily};
    position: relative;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;

    &.no-trendline .subheader-line {
      padding-bottom: 0.3em;
    }

    .text-container {
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: flex-start;
      .alert {
        font-size: ${theme.fontSizeSM};
        margin: -0.5em 0 0.4em;
        line-height: 1;
        padding: ${theme.sizeUnit}px;
        border-radius: ${theme.borderRadius}px;
      }
    }

    .kicker {
      line-height: 1em;
      margin-bottom: ${theme.sizeUnit * 2}px;
    }

    .metric-name {
      line-height: 1em;
      margin-bottom: ${theme.sizeUnit * 2}px;
    }

    .header-line {
      position: relative;
      line-height: 1em;
      white-space: nowrap;
      margin-bottom:${theme.sizeUnit * 2}px;
      span {
        position: absolute;
        bottom: 0;
      }
    }

    .subheader-line {
      line-height: 1em;
      margin-bottom: ${theme.sizeUnit * 2}px;
    }

    .subtitle-line {
      line-height: 1em;
      margin-bottom: ${theme.sizeUnit * 2}px;
    }

    &.custom-period-comparison {
      .header-line {
        font-weight: 600;
        letter-spacing: -0.025em;
        font-variant-numeric: tabular-nums;
      }

      .comparison-inline-summary {
        display: flex;
        align-items: baseline;
        gap: 8px;
        line-height: 20px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }

      .comparison-stat-primary {
        font-weight: 600;
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
      }

      .comparison-stat-primary.is-baseline {
        color: #475569;
      }

      .comparison-stat-primary.is-positive {
        color: #15803d;
      }

      .comparison-stat-primary.is-negative {
        color: #dc2626;
      }

      .comparison-stat-context {
        display: inline-flex;
        align-items: baseline;
        gap: 5px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        color: #64748b;
        font-weight: 400;
        font-variant-numeric: tabular-nums;
      }

      .comparison-stat-sep {
        color: #cbd5e1;
      }

      .comparison-stat-line {
        display: flex;
        align-items: baseline;
        gap: 6px;
        font-variant-numeric: tabular-nums;
      }

      .comparison-stat-label {
        display: inline-block;
        min-width: 38px;
        color: #64748b;
        font-weight: 400;
      }

      .comparison-stat-value {
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }

      .comparison-stat-value.is-baseline {
        color: #475569;
      }

      .comparison-stat-value.is-positive {
        color: #15803d;
      }

      .comparison-stat-value.is-negative {
        color: #dc2626;
      }
    }

    &.is-fallback-value {
      .kicker,
      .header-line,
      .subheader-line {
        opacity: 60%;
      }
    }
  `}
`;

export default StyledBigNumberVis;
