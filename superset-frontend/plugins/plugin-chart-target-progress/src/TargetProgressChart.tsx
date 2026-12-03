import React from 'react';
import {
  TargetProgressCardItem,
  TargetProgressChartProps,
} from './types';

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

function ProgressCard({
  card,
  standalone,
}: {
  card: TargetProgressCardItem;
  standalone: boolean;
}) {
  const badgeStyle = BADGE_STYLES[card.badgeTone];
  const tooltipText = card.tooltipLines.join('\n');

  const cardStyle: React.CSSProperties = standalone
    ? {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        height: '100%',
        padding: '6px 4px 4px',
        boxSizing: 'border-box',
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif',
      }
    : {
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: card.isSummary ? '#F8FAFC' : '#FFFFFF',
        border: card.isSummary
          ? '1px solid #CBD5E1'
          : '1px solid #E5E9F0',
        borderRadius: 12,
        padding: '14px 16px 12px',
        boxShadow: '0 1px 4px rgba(15, 23, 42, 0.03)',
        boxSizing: 'border-box',
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", Arial, sans-serif',
      };

  return (
    <div
      className="tp-card"
      data-test={`tp-card-${card.id}`}
      style={cardStyle}
      title={tooltipText}
    >
      {/* Top row: subtle label + optional soft badge */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 4,
        }}
      >
        <div
          style={{
            fontSize: standalone ? 13 : 13,
            fontWeight: card.isSummary ? 600 : 500,
            color: card.isSummary ? '#1E293B' : '#7B8794',
            lineHeight: '20px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {card.title}
        </div>
        {card.badgeText && (
          <div
            data-test={`tp-badge-${card.id}`}
            style={{
              flexShrink: 0,
              fontSize: 12,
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
          </div>
        )}
      </div>

      {/* Hero actual value + unit */}
      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          gap: 5,
          marginBottom: standalone ? 14 : 10,
          lineHeight: 1.15,
        }}
      >
        <span
          data-test={`tp-actual-${card.id}`}
          style={{
            fontSize: standalone ? 28 : 23,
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
            }}
          >
            {card.unitSuffix}
          </span>
        )}
      </div>

      {/* Signature sleek target progress track with knob & 3 vertical tier ticks */}
      <div
        className="tp-track-wrapper"
        style={{
          position: 'relative',
          height: 18,
          display: 'flex',
          alignItems: 'center',
          marginBottom: standalone ? 14 : 10,
        }}
      >
        {/* Background rail */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: 7,
            borderRadius: 999,
            backgroundColor: '#EBF0F5',
          }}
        >
          {/* Filled progress bar */}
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

        {/* Tier vertical tick markers */}
        {card.tiers.map(tier => (
          <div
            key={tier.key}
            data-test={`tp-tick-${card.id}-${tier.key}`}
            title={`${tier.label}: ${tier.formattedValue} (${tier.progressText})`}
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

        {/* Hollow white circular progress knob */}
        {card.actualPct !== null && (
          <div
            data-test={`tp-knob-${card.id}`}
            style={{
              position: 'absolute',
              left: `${card.actualPct}%`,
              top: '50%',
              transform: 'translate(-50%, -50%)',
              width: 11,
              height: 11,
              borderRadius: '50%',
              backgroundColor: '#FFFFFF',
              border: `2.5px solid ${card.progressColor}`,
              boxShadow: '0 1px 3px rgba(15, 23, 42, 0.16)',
              zIndex: 3,
            }}
          />
        )}
      </div>

      {/* Bottom 3-column tier breakdown */}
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
                  marginBottom: 3,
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

export default function TargetProgressChart({
  width,
  height,
  cards,
  cardsPerRow,
  isGrouped,
}: TargetProgressChartProps) {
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
        }}
      >
        暂无目标进度数据
      </div>
    );
  }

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
        <ProgressCard card={cards[0]} standalone />
      </div>
    );
  }

  const effectiveCols =
    cardsPerRow === 'auto'
      ? Math.max(1, Math.min(4, Math.floor(width / 320) || 1))
      : width < 520
        ? 1
        : width < 820
          ? Math.min(2, cardsPerRow)
          : cardsPerRow;

  return (
    <div
      data-test="tp-card-grid"
      style={{
        width,
        height,
        overflowY: 'auto',
        overflowX: 'hidden',
        padding: '4px 2px 8px',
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
        {cards.map(card => (
          <ProgressCard key={card.id} card={card} standalone={false} />
        ))}
      </div>
    </div>
  );
}
