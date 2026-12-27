import React from 'react';
import { Badge } from 'react-bootstrap';
import { RequestAccuracy } from '../api/featureRequestApi';

/** Reward Level badge plus trend sparkline. */
export const AccuracyBadge: React.FC<{ accuracy: RequestAccuracy }> = ({ accuracy }) => (
      <div className="d-flex align-items-center gap-2 flex-grow-1" style={{ minWidth: 0 }}>
        <Badge
          bg={accuracy.accuracyPct >= 90 ? 'success' : accuracy.accuracyPct >= 75 ? 'warning' : 'danger'}
          text={accuracy.accuracyPct >= 75 && accuracy.accuracyPct < 90 ? 'dark' : undefined}
          className="fw-normal flex-shrink-0"
          style={{ fontSize: '0.72rem' }}
          title={`Read-only LLM reward metric: ${accuracy.totalCompleted} unique completed item(s), ${accuracy.totalReopens} reopen(s)`}
        >
          Reward Level: {accuracy.accuracyPct.toFixed(1)}% ({accuracy.totalCompleted} done / {accuracy.totalReopens} reopened)
        </Badge>
        {accuracy.history && accuracy.history.length > 0 && (() => {
          const pts = accuracy.history.length === 1
            ? [accuracy.history[0], accuracy.history[0]]
            : accuracy.history;
          const vals = pts.map((p) => p.value);
          const min = Math.min(...vals);
          const max = Math.max(...vals);
          const pad = (max - min) * 0.1 || 2;
          const yMin = Math.max(0, min - pad);
          const yMax = Math.min(100, max + pad);
          const ySpan = yMax - yMin || 1;
          const color = accuracy.accuracyPct >= 90 ? '#198754' : accuracy.accuracyPct >= 75 ? '#d97706' : '#dc3545';
          const points = pts
            .map((p, idx) => {
              const x = (idx / (pts.length - 1)) * 100;
              const y = 2 + (1 - (p.value - yMin) / ySpan) * 16;
              return `${x.toFixed(2)},${y.toFixed(2)}`;
            })
            .join(' ');
          return (
            <div
              className="d-flex align-items-center border rounded px-1 bg-light flex-grow-1"
              style={{ height: 24, minWidth: 84 }}
              title="Reward Level trend over completed requests"
            >
              <svg
                width="100%"
                height={20}
                viewBox="0 0 100 20"
                preserveAspectRatio="none"
                aria-label="Reward Level sparkline"
              >
                <polyline
                  fill="none"
                  stroke={color}
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  points={points}
                />
              </svg>
            </div>
          );
        })()}
      </div>
);

export default AccuracyBadge;
