import React, { useState } from 'react';
import {
  TargetProgressCardItem,
  TargetProgressChartProps,
} from './types';

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif';

const BADGE_STYLES: Record<
  TargetProgressCardItem['badgeTone'],
  { bg: string; border: string; color: string }
> = {
  positive: { bg: '#F0FDF4', border: '#BBF7D0', color: '#15803D' },
  info: { bg: '#EFF8FA', border: '#C2E2E8', color: '#1E7A8C' },
  warning: { bg: '#FFFBEB', border: '#FDE68A', color: '#B45309' },
  negative: { bg: '#FDF6F4', border: '#F0D9D2', color: '#9A6B5C' },
  neutral: { bg: '#F8FAFC', border: '#E2E8F0', color: '#64748B' },
};

type HoverState = {
  card: TargetProgressCardItem;
  x: number;
  y: number;
} | null;

function ProgressTrack({ card }: { card: TargetProgressCardItem }) {
  return (
    <div
      className="tp-track-wrapper"
      style={{
        position: 'relative',
        height: 20,
        display: 'flex',
        alignItems: 'center',
        width: '100%',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 7,
          borderRadius: 999,
          backgroundColor: '#EBF0F5',
        }}
      >
        {card.actualPct !== null && (
          <div
            data-test={`tp-fill-${card.id}`}
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              height: '100%',
              width: `${card.actualPct}%`,
              borderRadius: 999,
              backgroundColor: card.progressColor,
              transition: 'width 260ms ease',
            }}
          />
        )}
      </div>

      {card.tiers.map(tier => (
        <div
          key={tier.key}
          data-test={`tp-tick-${card.id}-${tier.key}`}
          style={{
            position: 'absolute',
            left: `${tier.positionPct}%`,
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: 2,
            height: 16,
            borderRadius: 1,
            backgroundColor: tier.color,
            zIndex: 2,
          }}
        />
      ))}

      {card.actualPct !== null && (
        <div
          data-test={`tp-knob-${card.id}`}
          style={{
            position: 'absolute',
            left: `${card.actualPct}%`,
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: 12,
            height: 12,
            borderRadius: '50%',
            backgroundColor: '#FFFFFF',
            border: `2.5px solid ${card.progressColor}`,
            boxShadow: '0 1px 3px rgba(15, 23, 42, 0.16)',
            zIndex: 3,
          }}
        />
      )}
    </div>
  );
}

function StatusBadge({ card }: { card: TargetProgressCardItem }) {
  if (!card.badgeText) return null;
  const badgeStyle = BADGE_STYLES[card.badgeTone];
  return (
    <span
      data-test={`tp-badge-${card.id}`}
      style={{
        flexShrink: 0,
        fontSize: 11.5,
        fontWeight: 500,
        lineHeight: '18px',
        padding: '3px 10px',
        borderRadius: 8,
        backgroundColor: badgeStyle.bg,
        border: `1px solid ${badgeStyle.border}`,
        color: badgeStyle.color,
        whiteSpace: 'nowrap',
      }}
    >
      {card.badgeText}
    </span>
  );
}

function ProgressCard({
  card,
  standalone,
  hideTitle,
  selected,
  interactive,
  onSelect,
  onHover,
}: {
  card: TargetProgressCardItem;
  standalone: boolean;
  hideTitle: boolean;
  selected: boolean;
  interactive: boolean;
  onSelect?: () => void;
  onHover: (state: HoverState) => void;
}) {
  const cardStyle: React.CSSProperties = standalone
    ? {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        height: '100%',
        padding: hideTitle ? '2px 2px 4px' : '4px 2px 4px',
        boxSizing: 'border-box',
        fontFamily: FONT_FAMILY,
      }
    : {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: selected
          ? '#F8FCFD'
          : card.isSummary
            ? '#F8FAFC'
            : '#FFFFFF',
        border: selected
          ? '1.5px solid #1E7A8C'
          : card.isSummary
            ? '1px solid #CBD5E1'
            : '1px solid #E5E9F0',
        borderRadius: 12,
        padding: '14px 16px 12px',
        boxShadow: selected
          ? '0 0 0 2px rgba(30, 122, 140, 0.14)'
          : '0 1px 3px rgba(15, 23, 42, 0.03)',
        boxSizing: 'border-box',
        cursor: interactive ? 'pointer' : 'default',
        fontFamily: FONT_FAMILY,
        transition: 'border-color 140ms ease, box-shadow 140ms ease',
      };

  return (
    <div
      className="tp-card"
      data-test={`tp-card-${card.id}`}
      style={cardStyle}
      onClick={interactive ? onSelect : undefined}
      onMouseEnter={e => onHover({ card, x: e.clientX, y: e.clientY })}
      onMouseMove={e => onHover({ card, x: e.clientX, y: e.clientY })}
      onMouseLeave={() => onHover(null)}
    >
      {!hideTitle ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: standalone ? 4 : 6,
          }}
        >
          <div
            style={{
              fontSize: standalone ? 13 : 13.5,
              fontWeight: standalone ? 500 : 600,
              color: standalone ? '#7B8794' : '#1E293B',
              lineHeight: '20px',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {card.title}
          </div>
          <StatusBadge card={card} />
        </div>
      ) : null}

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: standalone ? 12 : 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 5,
            lineHeight: 1.15,
            minWidth: 0,
          }}
        >
          <span
            data-test={`tp-actual-${card.id}`}
            style={{
              fontSize: standalone ? 29 : 23,
              fontWeight: 700,
              color: '#0F172A',
              fontVariantNumeric: 'tabular-nums',
              letterSpacing: '-0.02em',
            }}
          >
            {card.formattedActual}
          </span>
          {card.unitSuffix && card.actualValue !== null && (
            <span
              style={{
                fontSize: 12,
                fontWeight: 400,
                color: '#8C95A6',
                whiteSpace: 'nowrap',
              }}
            >
              {card.unitSuffix}
            </span>
          )}
        </div>
        {hideTitle ? <StatusBadge card={card} /> : null}
      </div>

      <div style={{ marginBottom: standalone ? 12 : 10 }}>
        <ProgressTrack card={card} />
      </div>

      {card.tiers.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${card.tiers.length}, minmax(0, 1fr))`,
            gap: 8,
          }}
        >
          {card.tiers.map(tier => (
            <div key={tier.key} style={{ minWidth: 0 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                  fontSize: 11,
                  color: '#8C95A6',
                  marginBottom: 2,
                }}
              >
                <span
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: 2,
                    backgroundColor: tier.color,
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tier.label}
                </span>
              </div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  color: '#0F172A',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: '18px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {tier.formattedValue}
              </div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: tier.textColor,
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: '17px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {tier.progressText}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CompactTrackRow({
  card,
  wide,
  selected,
  interactive,
  onSelect,
  onHover,
}: {
  card: TargetProgressCardItem;
  wide: boolean;
  selected: boolean;
  interactive: boolean;
  onSelect?: () => void;
  onHover: (state: HoverState) => void;
}) {
  const shortUnit =
    card.unitSuffix === '万美元' ? '万' : card.unitSuffix;

  return (
    <div
      data-test={`tp-row-${card.id}`}
      onClick={interactive ? onSelect : undefined}
      onMouseEnter={e => onHover({ card, x: e.clientX, y: e.clientY })}
      onMouseMove={e => onHover({ card, x: e.clientX, y: e.clientY })}
      onMouseLeave={() => onHover(null)}
      style={{
        display: 'flex',
        flexDirection: wide ? 'row' : 'column',
        alignItems: wide ? 'center' : 'stretch',
        gap: wide ? 18 : 8,
        padding: '11px 6px',
        borderBottom: '1px solid #F1F5F9',
        backgroundColor: selected ? '#EFF8FA' : 'transparent',
        borderRadius: selected ? 8 : 0,
        cursor: interactive ? 'pointer' : 'default',
        fontFamily: FONT_FAMILY,
        transition: 'background-color 140ms ease',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          width: wide ? 236 : '100%',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              color: '#0F172A',
              width: 64,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {card.title}
          </span>
          <StatusBadge card={card} />
        </div>
        <div
          style={{
            textAlign: 'right',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <span
            data-test={`tp-actual-${card.id}`}
            style={{ fontSize: 15, fontWeight: 700, color: '#0F172A' }}
          >
            {card.formattedActual}
          </span>
          {shortUnit && card.actualValue !== null && (
            <span style={{ fontSize: 11, color: '#94A3B8', marginLeft: 2 }}>
              {shortUnit}
            </span>
          )}
        </div>
      </div>

      <div style={{ flex: 1, minWidth: wide ? 160 : 0 }}>
        <ProgressTrack card={card} />
      </div>

      {card.tiers.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${card.tiers.length}, minmax(0, 1fr))`,
            gap: 12,
            width: wide ? 288 : '100%',
            flexShrink: 0,
            textAlign: wide ? 'right' : 'left',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {card.tiers.map(tier => (
            <div key={tier.key} style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 11,
                  color: '#94A3B8',
                  lineHeight: '15px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {tier.label} {tier.formattedValue}
              </div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: tier.textColor,
                  lineHeight: '17px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {tier.progressText}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HoverTooltip({ hover }: { hover: HoverState }) {
  if (!hover) return null;
  const { card, x, y } = hover;
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 900;
  const tipW = 224;
  const tipH = 148;
  const left = x + 14 + tipW > winW ? Math.max(8, x - tipW - 14) : x + 14;
  const top = y + 14 + tipH > winH ? Math.max(8, y - tipH - 14) : y + 14;
  const unitDisplay = card.unitSuffix ? ` ${card.unitSuffix}` : '';

  return (
    <div
      style={{
        position: 'fixed',
        left,
        top,
        zIndex: 9999,
        pointerEvents: 'none',
        backgroundColor: 'rgba(15, 23, 42, 0.94)',
        color: '#F8FAFC',
        borderRadius: 10,
        padding: '10px 13px',
        fontSize: 12,
        lineHeight: 1.55,
        minWidth: 208,
        boxShadow: '0 10px 26px rgba(15, 23, 42, 0.24)',
        fontFamily: FONT_FAMILY,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          fontWeight: 600,
          marginBottom: 4,
        }}
      >
        <span>{card.title}</span>
        <span style={{ fontSize: 11, fontWeight: 400, color: '#CBD5E1' }}>
          {card.tierLabel}
        </span>
      </div>
      <div
        style={{
          paddingBottom: 6,
          marginBottom: 6,
          borderBottom: '1px solid rgba(148, 163, 184, 0.25)',
          color: '#E2E8F0',
        }}
      >
        实际：
        <strong style={{ color: '#FFFFFF' }}>
          {card.formattedActual}
          {card.actualValue !== null ? unitDisplay : ''}
        </strong>
      </div>
      {card.tiers.map(tier => (
        <div
          key={tier.key}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
            color: '#CBD5E1',
          }}
        >
          <span>{tier.label}</span>
          <span>
            {tier.formattedValue}（{tier.progressText}）
          </span>
        </div>
      ))}
      {card.gapTargetText && (
        <div
          style={{
            marginTop: 6,
            paddingTop: 6,
            borderTop: '1px solid rgba(148, 163, 184, 0.25)',
            display: 'flex',
            justifyContent: 'space-between',
            color: '#CBD5E1',
          }}
        >
          <span>较达标</span>
          <strong style={{ color: '#FFFFFF' }}>{card.gapTargetText}</strong>
        </div>
      )}
    </div>
  );
}

export default function TargetProgressChart({
  width,
  height,
  cards,
  cardsPerRow,
  displayMode,
  isGrouped,
  hideSingleTitle,
  defaultVisibleCount,
  hasExternalFilter,
  groupbyColumn,
  emitCrossFilters,
  selectedValues,
  setDataMask,
}: TargetProgressChartProps) {
  const [expanded, setExpanded] = useState(false);
  const [hover, setHover] = useState<HoverState>(null);

  if (!cards || cards.length === 0) {
    return (
      <div
        style={{
          width,
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#94A3B8',
          fontSize: 13,
          fontFamily: FONT_FAMILY,
        }}
      >
        暂无数据
      </div>
    );
  }

  const canCrossFilter = Boolean(
    emitCrossFilters && setDataMask && groupbyColumn,
  );

  const toggleCrossFilter = (val?: string) => {
    if (!canCrossFilter || !setDataMask || !groupbyColumn || !val) return;
    const isAlreadySelected = selectedValues.includes(val);
    const nextValues = isAlreadySelected ? [] : [val];
    setDataMask({
      extraFormData:
        nextValues.length > 0
          ? { filters: [{ col: groupbyColumn, op: 'IN', val: nextValues }] }
          : {},
      filterState: {
        value: nextValues.length > 0 ? nextValues : null,
      },
    });
  };

  if (!isGrouped) {
    return (
      <div
        style={{
          width,
          height,
          overflow: 'hidden',
          boxSizing: 'border-box',
        }}
      >
        <ProgressCard
          card={cards[0]}
          standalone
          hideTitle={hideSingleTitle}
          selected={false}
          interactive={false}
          onHover={setHover}
        />
        <HoverTooltip hover={hover} />
      </div>
    );
  }

  // Cap visible rows only when unfiltered & not manually expanded
  const shouldCap =
    defaultVisibleCount > 0 &&
    !hasExternalFilter &&
    !expanded &&
    cards.length > defaultVisibleCount;
  const visibleCards = shouldCap ? cards.slice(0, defaultVisibleCount) : cards;
  const hiddenCount = cards.length - visibleCards.length;
  const showExpandButton =
    defaultVisibleCount > 0 &&
    !hasExternalFilter &&
    cards.length > defaultVisibleCount;

  const expandBar = showExpandButton ? (
    <div
      style={{
        display: 'flex',
        justifyContent: 'center',
        paddingTop: 10,
        paddingBottom: 2,
      }}
    >
      <button
        type="button"
        data-test="tp-expand-toggle"
        onClick={() => setExpanded(prev => !prev)}
        style={{
          fontSize: 12,
          fontWeight: 500,
          color: '#1E7A8C',
          backgroundColor: '#F8FAFC',
          border: '1px solid #E2E8F0',
          borderRadius: 999,
          padding: '4px 14px',
          cursor: 'pointer',
          fontFamily: FONT_FAMILY,
        }}
      >
        {hiddenCount > 0
          ? `展开全部 (${cards.length}) ▾`
          : `收起至前 ${defaultVisibleCount} 项 ▴`}
      </button>
    </div>
  ) : null;

  if (displayMode === 'list') {
    const isWide = width >= 720;
    return (
      <div
        data-test="tp-track-list"
        style={{
          width,
          height,
          overflowY: 'auto',
          overflowX: 'hidden',
          padding: '0 2px 6px',
          boxSizing: 'border-box',
        }}
      >
        <div>
          {visibleCards.map(card => (
            <CompactTrackRow
              key={card.id}
              card={card}
              wide={isWide}
              selected={Boolean(
                card.rawGroupValue &&
                  selectedValues.includes(card.rawGroupValue),
              )}
              interactive={Boolean(canCrossFilter && card.rawGroupValue)}
              onSelect={() => toggleCrossFilter(card.rawGroupValue)}
              onHover={setHover}
            />
          ))}
        </div>
        {expandBar}
        <HoverTooltip hover={hover} />
      </div>
    );
  }

  // Adaptive grid columns: never leave empty ghost columns when filtered to 1–2 items
  const configuredCols =
    cardsPerRow === 'auto'
      ? Math.max(1, Math.min(4, Math.floor(width / 320) || 1))
      : width < 520
        ? 1
        : width < 820
          ? Math.min(2, cardsPerRow)
          : cardsPerRow;
  const effectiveCols = Math.max(
    1,
    Math.min(configuredCols, visibleCards.length),
  );

  return (
    <div
      data-test="tp-card-grid"
      style={{
        width,
        height,
        overflowY: 'auto',
        overflowX: 'hidden',
        padding: '2px 2px 8px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${effectiveCols}, minmax(0, 1fr))`,
          gap: 14,
          alignItems: 'stretch',
        }}
      >
        {visibleCards.map(card => (
          <ProgressCard
            key={card.id}
            card={card}
            standalone={false}
            hideTitle={false}
            selected={Boolean(
              card.rawGroupValue && selectedValues.includes(card.rawGroupValue),
            )}
            interactive={Boolean(canCrossFilter && card.rawGroupValue)}
            onSelect={() => toggleCrossFilter(card.rawGroupValue)}
            onHover={setHover}
          />
        ))}
      </div>
      {expandBar}
      <HoverTooltip hover={hover} />
    </div>
  );
}
