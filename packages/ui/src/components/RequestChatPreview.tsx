import React from 'react';
import { Badge } from 'react-bootstrap';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp|avif);base64,[a-z0-9+/=]+$/i;

const transformMarkdownUrl = (url: string): string =>
  SAFE_IMAGE_DATA_URL_RE.test(url.trim()) ? url.trim() : defaultUrlTransform(url);

export interface ChatTurn {
  role: 'requester' | 'agent';
  label: string;
  timestamp?: string;
  body: string;
  isReadOnly?: boolean;
}

const TURN_SPLIT_RE = /\n{1,2}---\n(?=\*\*(?:Completed|Reopened)\*\*\s*\()/;
const TURN_HEADER_RE = /^\*\*(Completed|Reopened)\*\*\s*\(([^)]+)\)(?::\s*([\s\S]*))?$/;

const formatIsoTimestamp = (iso?: string | null): string | undefined => {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const parseRequestChatThread = (
  description: string | undefined | null,
  completionFeedback?: string | null,
  createdAt?: string | null,
  completedAt?: string | null
): ChatTurn[] => {
  const raw = (description || '').trim();
  const segments = raw ? raw.split(TURN_SPLIT_RE) : [];
  const turns: ChatTurn[] = [];

  segments.forEach((seg, idx) => {
    const trimmed = seg.trim();
    if (!trimmed) return;

    const match = trimmed.match(TURN_HEADER_RE);
    if (match) {
      const kind = match[1];
      const timestamp = match[2]?.trim();
      const body = (match[3] || '').trim();
      if (kind === 'Completed') {
        turns.push({
          role: 'agent',
          label: 'Completed',
          timestamp,
          body: body || '_No completion notes recorded._',
        });
      } else {
        turns.push({
          role: 'requester',
          label: 'Reopened',
          timestamp,
          body: body || '_Reopened without comment._',
        });
      }
      return;
    }

    turns.push({
      role: 'requester',
      label: idx === 0 ? 'Request' : 'Follow-up',
      timestamp: idx === 0 ? formatIsoTimestamp(createdAt) : undefined,
      body: trimmed,
    });
  });

  if (completionFeedback && completionFeedback.trim()) {
    turns.push({
      role: 'agent',
      label: 'Completed',
      timestamp: formatIsoTimestamp(completedAt),
      body: completionFeedback.trim(),
      isReadOnly: true,
    });
  }

  return turns;
};

interface RequestChatPreviewProps {
  description?: string | null;
  completionFeedback?: string | null;
  createdAt?: string | null;
  completedAt?: string | null;
}

export const RequestChatPreview: React.FC<RequestChatPreviewProps> = ({
  description,
  completionFeedback,
  createdAt,
  completedAt,
}) => {
  const turns = parseRequestChatThread(description, completionFeedback, createdAt, completedAt);

  if (turns.length === 0) {
    return <p className="text-muted mb-0">No description provided.</p>;
  }

  return (
    <div className="d-flex flex-column gap-3" data-testid="request-chat-preview">
      {turns.map((turn, index) => {
        const isRequester = turn.role === 'requester';
        const isReopen = turn.label === 'Reopened';
        const bubbleStyle: React.CSSProperties = isRequester
          ? {
              maxWidth: '88%',
              borderRadius: '14px',
              borderTopLeftRadius: '4px',
              padding: '10px 14px',
              backgroundColor: isReopen ? 'rgba(245, 158, 11, 0.10)' : 'rgba(59, 130, 246, 0.10)',
              border: isReopen
                ? '1px solid rgba(245, 158, 11, 0.35)'
                : '1px solid rgba(59, 130, 246, 0.30)',
            }
          : {
              maxWidth: '88%',
              borderRadius: '14px',
              borderTopRightRadius: '4px',
              padding: '10px 14px',
              backgroundColor: 'rgba(16, 185, 129, 0.10)',
              border: '1px solid rgba(16, 185, 129, 0.30)',
            };

        return (
          <div
            key={`${turn.label}-${index}`}
            className={`d-flex ${isRequester ? 'justify-content-start' : 'justify-content-end'}`}
          >
            <div style={bubbleStyle}>
              <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
                <Badge bg={isRequester ? (isReopen ? 'warning' : 'primary') : 'success'} text={isReopen ? 'dark' : undefined}>
                  {isRequester ? (isReopen ? 'You · Reopened' : 'You · Request') : 'Agent · Completed'}
                </Badge>
                {turn.timestamp && (
                  <small className="text-muted" style={{ fontSize: '0.75rem' }}>
                    {turn.timestamp}
                  </small>
                )}
                {turn.isReadOnly && (
                  <small className="text-muted" style={{ fontSize: '0.72rem' }}>
                    (read-only)
                  </small>
                )}
              </div>
              <div className="request-chat-markdown" style={{ fontSize: '0.92rem' }}>
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  urlTransform={transformMarkdownUrl}
                  components={{
                    img: ({ node: _node, ...props }) => (
                      <img
                        {...props}
                        alt={props.alt || 'attachment'}
                        style={{
                          maxWidth: '100%',
                          height: 'auto',
                          borderRadius: '6px',
                          marginTop: '6px',
                          marginBottom: '6px',
                          border: '1px solid rgba(255, 255, 255, 0.14)',
                          display: 'block',
                        }}
                      />
                    ),
                  }}
                >
                  {turn.body}
                </ReactMarkdown>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
