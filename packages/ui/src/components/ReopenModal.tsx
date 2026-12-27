import React, { useEffect, useRef, useState } from 'react';
import { Alert, Button, Form, Modal } from 'react-bootstrap';
import type { FeatureRequest } from '../api/featureRequestApi';
import { withCommitPushPostfix } from './FeatureRequestModal';

export interface ReopenModalProps {
  target: FeatureRequest | null;
  busy: boolean;
  onClose: () => void;
  onReopen: (id: number, comment: string | undefined, noPenalty: boolean) => Promise<void>;
}

/**
 * Confirmation modal for reopening a completed/verified request with an optional comment.
 * Resets comment, error, noPenalty, and commitPush whenever opened for a target, and
 * avoids appending COMMIT_PUSH_POSTFIX when the comment is left empty.
 */
const ReopenModal: React.FC<ReopenModalProps> = ({ target, busy, onClose, onReopen }) => {
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [noPenalty, setNoPenalty] = useState(false);
  const [commitPush, setCommitPush] = useState(true);
  const inFlightRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!target) return;
    setComment('');
    setError(null);
    setNoPenalty(false);
    setCommitPush(true);
  }, [target]);

  const confirmReopen = async () => {
    if (!target || inFlightRef.current) return;
    const commentText = textareaRef.current ? textareaRef.current.value : comment;
    const trimmed = commentText.trim();
    const finalComment = trimmed ? withCommitPushPostfix(commentText, commitPush) : undefined;

    inFlightRef.current = true;
    setError(null);
    try {
      await onReopen(target.id, finalComment, noPenalty);
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Reopen failed - your comment is kept, please retry.');
    } finally {
      inFlightRef.current = false;
    }
  };

  const confirmReopenRef = useRef(confirmReopen);
  confirmReopenRef.current = confirmReopen;

  useEffect(() => {
    if (target === null) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const currentText = textareaRef.current ? textareaRef.current.value : comment;
        if (!currentText.trim() && !inFlightRef.current) {
          e.preventDefault();
          onClose();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        confirmReopenRef.current();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [target, comment, onClose]);

  return (
    <Modal
      show={target !== null}
      onHide={() => {
        if (!inFlightRef.current) onClose();
      }}
      backdrop="static"
      keyboard={false}
      centered
      data-escape-guard={comment.trim().length > 0 ? 'true' : undefined}
    >
      <Modal.Header closeButton>
        <Modal.Title>Reopen “{target?.feature}”</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        {error && <Alert variant="danger">{error}</Alert>}
        <Form.Group>
          <Form.Label>Why is it being reopened? (optional)</Form.Label>
          <Form.Control
            ref={textareaRef}
            as="textarea"
            rows={4}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="What still needs fixing…"
            autoFocus
          />
          <Form.Text className="text-muted">
            Saved at the end of the description so the next pass picks up the context. Moves to the top of Active as Reopened.
          </Form.Text>
        </Form.Group>
        <Form.Check
          id="reopen-no-penalty"
          type="checkbox"
          className="mt-3"
          label="Don't Count for a penalty"
          checked={noPenalty}
          onChange={(e) => setNoPenalty(e.target.checked)}
        />
        <Form.Check
          id="reopen-commit-push-check"
          type="checkbox"
          className="mt-2"
          label="Commit and push upon completion"
          checked={commitPush}
          onChange={(e) => setCommitPush(e.target.checked)}
        />
      </Modal.Body>
      <Modal.Footer>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            if (!inFlightRef.current) onClose();
          }}
        >
          Cancel
        </Button>
        <Button
          variant="info"
          data-modal-confirm="true"
          disabled={busy}
          onClick={() => void confirmReopen()}
        >
          {busy ? 'Reopening…' : 'Reopen'}
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

export default ReopenModal;
