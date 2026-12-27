import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Form, Modal } from 'react-bootstrap';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/avif',
]);
const ALLOWED_IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif';

const readImageAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

export const COMMIT_PUSH_POSTFIX = 'Commit and push the change upon completion.';

export const hasCommitPushPostfix = (description: string | undefined): boolean =>
  (description || '').trimEnd().endsWith(COMMIT_PUSH_POSTFIX);

export const stripCommitPushPostfix = (description: string | undefined): string => {
  const current = (description || '').trimEnd();
  if (!current.endsWith(COMMIT_PUSH_POSTFIX)) return description || '';
  return current.slice(0, current.length - COMMIT_PUSH_POSTFIX.length).trimEnd();
};

export const withCommitPushPostfix = (description: string | undefined, commitPush: boolean): string | undefined => {
  if (!commitPush) return description;
  const current = (description || '').trimEnd();
  if (current.endsWith(COMMIT_PUSH_POSTFIX)) return description;
  return current ? `${current}\n\n${COMMIT_PUSH_POSTFIX}` : COMMIT_PUSH_POSTFIX;
};

export interface FeatureRequestFormValues {
  feature: string;
  description: string;
  parallelizable: boolean;
  straightToCompleted: boolean;
  lastReopenNoPenalty?: boolean;
}

export interface FeatureRequestModalProps {
  show: boolean;
  onHide: () => void;
  editingId?: number | null;
  initialFeature?: string;
  initialDescription?: string;
  initialParallelizable?: boolean;
  initialStraightToCompleted?: boolean;
  isReopened?: boolean;
  initialNoPenalty?: boolean;
  submitLabel?: string;
  onSubmit: (values: FeatureRequestFormValues) => Promise<void>;
  /** Optional DOM container for React-Bootstrap Modal portal (e.g. Shadow DOM root). */
  container?: HTMLElement | null;
}

const FeatureRequestModal: React.FC<FeatureRequestModalProps> = ({
  show,
  onHide,
  editingId = null,
  initialFeature = 'General',
  initialDescription = '',
  initialParallelizable = true,
  initialStraightToCompleted = false,
  isReopened = false,
  initialNoPenalty = false,
  submitLabel,
  onSubmit,
  container,
}) => {
  const [feature, setFeature] = useState(initialFeature);
  const [description, setDescription] = useState('');
  const [parallelizable, setParallelizable] = useState(initialParallelizable);
  const [commitPush, setCommitPush] = useState(true);
  const [straightToCompleted, setStraightToCompleted] = useState(initialStraightToCompleted);
  const [noPenalty, setNoPenalty] = useState(initialNoPenalty);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [dragOverDesc, setDragOverDesc] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; dx: number; dy: number } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dialogNode = useCallback((): HTMLElement | null => {
    const root = (container ?? document).querySelector('.suggest-dialog');
    return (root?.querySelector('.modal-dialog') as HTMLElement | null) ?? null;
  }, [container]);

  useEffect(() => {
    if (!show) return;
    setFeature(initialFeature);
    setDescription(editingId ? stripCommitPushPostfix(initialDescription) : initialDescription);
    setParallelizable(initialParallelizable);
    setCommitPush(editingId ? hasCommitPushPostfix(initialDescription) : true);
    setStraightToCompleted(initialStraightToCompleted);
    setNoPenalty(initialNoPenalty);
    setSubmitError(null);
    setDragOverDesc(false);
    dragRef.current = null;
    requestAnimationFrame(() => dialogNode()?.style.removeProperty('transform'));
  }, [show, editingId, initialFeature, initialDescription, initialParallelizable, initialStraightToCompleted, initialNoPenalty, dialogNode]);

  const onDialogHeaderMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const node = dialogNode();
    if (!node) return;
    const m = /translate\((-?\d+(?:\.\d+)?)px,\s*(-?\d+(?:\.\d+)?)px\)/.exec(node.style.transform || '');
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      dx: m ? Number(m[1]) : 0,
      dy: m ? Number(m[2]) : 0,
    };
    e.preventDefault();
  }, [dialogNode]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const node = dialogNode();
      if (!node) {
        dragRef.current = null;
        return;
      }
      node.style.transform = `translate(${drag.dx + e.clientX - drag.startX}px, ${drag.dy + e.clientY - drag.startY}px)`;
    };
    const onMouseUp = () => {
      dragRef.current = null;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [dialogNode]);

  const insertImages = async (files: File[]) => {
    if (files.length === 0) return;
    if (files.some((f) => !ALLOWED_IMAGE_TYPES.has(f.type.toLowerCase()))) {
      setSubmitError('Unsupported image type. Allowed types: PNG, JPEG, GIF, WebP, and AVIF.');
      return;
    }
    if (files.some((f) => f.size > MAX_IMAGE_BYTES)) {
      setSubmitError('Image must be 5 MB or smaller.');
      return;
    }
    setSubmitError(null);
    try {
      const snippets = await Promise.all(
        files.map(async (file) => {
          const dataUrl = await readImageAsDataUrl(file);
          const alt = (file.name || 'screenshot').replace(/[\[\]]/g, '');
          return `![${alt}](${dataUrl})`;
        }),
      );
      const block = snippets.join('\n');
      const el = textareaRef.current;
      const start = el?.selectionStart ?? null;
      const end = el?.selectionEnd ?? null;
      setDescription((prev) => {
        if (start === null || end === null) {
          return prev ? `${prev.trimEnd()}\n\n${block}` : block;
        }
        const before = prev.slice(0, start);
        const after = prev.slice(end);
        const prefix = before && !before.endsWith('\n') ? '\n' : '';
        const suffix = after && !after.startsWith('\n') ? '\n' : '';
        return `${before}${prefix}${block}${suffix}${after}`;
      });
    } catch (e: any) {
      setSubmitError(e?.message || 'Could not attach image.');
    }
  };

  const handleDescriptionPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const itemFiles = items
      .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
      .map((it) => it.getAsFile())
      .filter((f): f is File => f !== null);
    const files = itemFiles.length > 0
      ? itemFiles
      : Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    void insertImages(files);
  };

  const handleDescriptionDrop = (e: React.DragEvent<HTMLTextAreaElement>) => {
    setDragOverDesc(false);
    const files = Array.from(e.dataTransfer?.files || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    e.preventDefault();
    void insertImages(files);
  };

  const handleSubmit = async () => {
    if (!feature.trim() || saving) return;
    setSaving(true);
    setSubmitError(null);
    try {
      await onSubmit({
        feature: feature.trim(),
        description: withCommitPushPostfix(description, commitPush) ?? '',
        parallelizable,
        straightToCompleted,
        ...(isReopened ? { lastReopenNoPenalty: noPenalty } : {}),
      });
      onHide();
    } catch (e: any) {
      setSubmitError(e?.response?.data?.message || e?.message || 'Could not save the feature request.');
    } finally {
      setSaving(false);
    }
  };

  const onModalKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      handleSubmit();
    }
  };

  const buttonText = submitLabel ?? (editingId ? 'Save' : 'File request');

  return (
    <Modal show={show} onHide={onHide} onKeyDown={onModalKeyDown} centered container={container ?? undefined} data-no-suggest className="suggest-dialog">
      <Modal.Header
        closeButton
        onMouseDown={onDialogHeaderMouseDown}
        style={{ cursor: 'move', userSelect: 'none' }}
        title="Drag to move"
      >
        <Modal.Title>{editingId ? `Edit request #${editingId}` : '💡 New feature request'}</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <Form.Group className="mb-3" controlId="form-feature-input">
          <Form.Label>Feature</Form.Label>
          <Form.Control
            value={feature}
            onChange={(e) => setFeature(e.target.value)}
            placeholder="Overview / P&L Chart"
          />
          <Form.Text className="text-muted">Breadcrumb of where this applies. Prefilled by long-press capture.</Form.Text>
          {!editingId && feature.trim() && !feature.includes('/') && (
            <Form.Text className="text-warning d-block">
              Only root app label detected. Add <code>data-feature=&quot;Page Name&quot;</code> on page containers for automatic <code>App / Page / Section</code> paths.
            </Form.Text>
          )}
        </Form.Group>
        <Form.Group className="mb-3">
          <div className="d-flex justify-content-between align-items-center mb-1">
            <Form.Label className="mb-0" htmlFor="form-description-input">
              Description (Markdown)
            </Form.Label>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="p-0 text-decoration-none"
              onClick={() => fileInputRef.current?.click()}
            >
              📎 Attach image
            </Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_IMAGE_ACCEPT}
            multiple
            hidden
            aria-label="Attach image"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void insertImages(files);
            }}
          />
          <Form.Control
            id="form-description-input"
            ref={textareaRef}
            as="textarea"
            rows={5}
            className={dragOverDesc ? 'border-primary' : undefined}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onPaste={handleDescriptionPaste}
            onDragOver={(e) => {
              if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
                e.preventDefault();
                setDragOverDesc(true);
              }
            }}
            onDragLeave={() => setDragOverDesc(false)}
            onDrop={handleDescriptionDrop}
            placeholder="What should change, in **Markdown**… (paste or drop images)"
          />
        </Form.Group>
        <Form.Check
          type="switch"
          id="form-parallelizable-switch"
          label="Parallelizable (allow running alongside other jobs when Max Parallel > 1)"
          checked={parallelizable}
          onChange={(e) => setParallelizable(e.target.checked)}
        />
        <Form.Check
          type="checkbox"
          id="form-commit-push-check"
          label="Commit and push upon completion"
          checked={commitPush}
          onChange={(e) => setCommitPush(e.target.checked)}
          className="mt-2"
        />
        <Form.Check
          type="checkbox"
          id="form-straight-to-completed-check"
          label="Straight to Completed"
          checked={straightToCompleted}
          onChange={(e) => setStraightToCompleted(e.target.checked)}
          className="mt-2"
        />
        {isReopened && (
          <Form.Check
            type="checkbox"
            id="form-no-penalty-check"
            label="Don't Count for a penalty"
            checked={noPenalty}
            onChange={(e) => setNoPenalty(e.target.checked)}
            className="mt-2"
          />
        )}
        {submitError && <div className="alert alert-danger mt-3 mb-0 py-2">{submitError}</div>}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="secondary" onClick={onHide}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!feature.trim() || saving} onClick={handleSubmit}>
          {saving ? (editingId ? 'Saving…' : 'Filing…') : buttonText}
        </Button>
      </Modal.Footer>
    </Modal>
  );
};

export default FeatureRequestModal;
