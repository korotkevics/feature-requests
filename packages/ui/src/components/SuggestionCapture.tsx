import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/featureRequestApi';
import FeatureRequestModal, { type FeatureRequestFormValues } from './FeatureRequestModal';
import {
  collectFeatureLocation,
  formatBreadcrumb,
  isSuppressedTarget,
  menuItemLabel,
  menuAreaCrumb,
} from './suggestionPath';

const HOLD_MS = 600;
const MOVE_TOLERANCE_PX = 12;
const BUTTON_TTL_MS = 8000;

export interface SuggestionCaptureProps {
  /** Resolves the current route to the menu label, e.g. '/' -> 'Overview'. */
  getAppLabel?: (path: string) => string;
  /** Project/app tag sent with created requests (e.g. 'my-app'). */
  project?: string;
  /** Base URL of the feature-requests API (defaults to 'http://requests.localhost/api/requests'). */
  apiBaseUrl?: string;
  /** Optional DOM container for the modal portal (e.g. Shadow DOM root). */
  modalContainer?: HTMLElement | null;
}

const defaultGetAppLabel = (path: string) => {
  if (typeof document !== 'undefined' && document.title) {
    return document.title;
  }
  return path === '/' ? 'Home' : path.replace(/^\/+/, '');
};

/**
 * Global long-press listener. Holding still for HOLD_MS anywhere in the app
 * summons a floating suggestion button; clicking it opens a prefilled
 * "file a feature request" popup.
 * Never interferes with clicks, drags, chart zooms or text selection.
 */
const SuggestionCapture: React.FC<SuggestionCaptureProps> = ({
  getAppLabel = defaultGetAppLabel,
  project = 'default',
  apiBaseUrl = 'http://requests.localhost/api/requests',
  modalContainer,
}) => {
  const [buttonPos, setButtonPos] = useState<{ x: number; y: number; feature: string } | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [feature, setFeature] = useState('');
  const [description, setDescription] = useState('');
  const [showToast, setShowToast] = useState(false);

  const pressRef = useRef<{ x: number; y: number; target: HTMLElement } | null>(null);
  const timerRef = useRef<number | null>(null);
  const hideRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const suppressClickCleanupRef = useRef<(() => void) | null>(null);

  const clearSuppressClick = useCallback(() => {
    suppressClickCleanupRef.current?.();
    suppressClickCleanupRef.current = null;
  }, []);

  const armSuppressClick = useCallback(() => {
    clearSuppressClick();
    const onCaptureClick = (e: MouseEvent) => {
      clearSuppressClick();
      const target = e.target as HTMLElement | null;
      const inNoSuggest = e.composedPath?.().some(
        (n) => n instanceof HTMLElement && n.hasAttribute('data-no-suggest')
      );
      if (inNoSuggest || target?.closest?.('[data-no-suggest]')) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
    };
    window.addEventListener('click', onCaptureClick, true);
    suppressClickCleanupRef.current = () => {
      window.removeEventListener('click', onCaptureClick, true);
    };
  }, [clearSuppressClick]);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const hideButton = useCallback(() => {
    setButtonPos(null);
    if (hideRef.current !== null) {
      window.clearTimeout(hideRef.current);
      hideRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      clearSuppressClick();
      const target = e.target as HTMLElement;
      // Never react to presses on our own button/modal (including inside Shadow DOM):
      // the click that opens the form starts with a pointerdown, which must not dismiss the button.
      const inNoSuggest = e.composedPath?.().some(
        (n) => n instanceof HTMLElement && n.hasAttribute('data-no-suggest')
      );
      if (inNoSuggest || target.closest?.('[data-no-suggest]')) return;
      hideButton();
      // Primary button / touch only; never hijack right-click or chords.
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      // Strict === so synthetic events (which lack isPrimary) still work;
      // only an explicit secondary multi-touch point is ignored.
      if (e.isPrimary === false) return;
      pressRef.current = { x: e.clientX, y: e.clientY, target };
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const press = pressRef.current;
        pressRef.current = null;
        if (!press) return;
        if (isSuppressedTarget(press.target)) return;
        if (!document.contains(press.target)) return;
        // A press on a sidebar menu entry addresses the app it points to,
        // not the page currently shown — prefill exactly that label. Any other
        // press inside the menu area (widgets, group headers, future additions)
        // resolves generically via menuAreaCrumb instead of the current page.
        const menuLabel = menuItemLabel(press.target);
        const crumb = menuLabel ?? menuAreaCrumb(press.target) ?? (() => {
          const { app, sections } = collectFeatureLocation(press.target);
          const fallback = getAppLabel(window.location.pathname);
          return formatBreadcrumb(app, sections, fallback);
        })();
        setButtonPos({ x: press.x, y: press.y, feature: crumb });
        armSuppressClick();
        hideRef.current = window.setTimeout(hideButton, BUTTON_TTL_MS);
      }, HOLD_MS);
    };

    const onPointerMove = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press) return;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOLERANCE_PX) {
        pressRef.current = null;
        clearTimer();
      }
    };

    const onPointerUp = () => {
      pressRef.current = null;
      clearTimer();
    };

    const onScroll = () => hideButton();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        hideButton();
        setShowForm(false);
      }
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKeyDown);
      clearTimer();
      clearSuppressClick();
    };
  }, [getAppLabel, hideButton, armSuppressClick, clearSuppressClick]);

  const openForm = () => {
    if (!buttonPos) return;
    setFeature(buttonPos.feature);
    setDescription('');
    hideButton();
    setShowForm(true);
  };

  useEffect(() => {
    const onOpenFeatureRequest = (event: Event) => {
      const customEvent = event as CustomEvent<{ feature?: string; description?: string }>;
      event.preventDefault();
      setFeature(customEvent.detail?.feature || 'General');
      setDescription(customEvent.detail?.description || '');
      hideButton();
      setShowForm(true);
    };
    window.addEventListener('feature-requests:open', onOpenFeatureRequest);
    return () => {
      window.removeEventListener('feature-requests:open', onOpenFeatureRequest);
    };
  }, [hideButton]);

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
  }, []);

  const submit = async (values: FeatureRequestFormValues) => {
    try {
      await apiRequest(apiBaseUrl.replace(/\/+$/, ''), {
        method: 'POST',
        json: {
          ...values,
          project,
        },
      });
      window.dispatchEvent(new CustomEvent('feature-requests:created'));
      setShowToast(true);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setShowToast(false), 3500);
    } catch {
      throw new Error('Could not file the request. Is the feature-requests service reachable?');
    }
  };

  return (
    <>
      {buttonPos && (
        <button
          type="button"
          data-no-suggest
          title="File a new feature request for this spot"
          onClick={openForm}
          style={{
            position: 'fixed',
            left: Math.min(buttonPos.x, window.innerWidth - 60),
            top: Math.max(buttonPos.y - 56, 8),
            zIndex: 2000,
            width: 44,
            height: 44,
            borderRadius: '50%',
            border: '2px solid var(--bs-primary)',
            background: 'var(--bs-body-bg)',
            fontSize: 22,
            cursor: 'pointer',
            boxShadow: '0 4px 14px rgba(0,0,0,0.4)',
          }}
        >
          💡
        </button>
      )}

      <FeatureRequestModal
        show={showForm}
        onHide={() => setShowForm(false)}
        initialFeature={feature}
        initialDescription={description}
        submitLabel="File request"
        onSubmit={submit}
        container={modalContainer}
      />

      {showToast && (
        <div
          role="status"
          data-no-suggest
          className="alert alert-success shadow-lg mb-0"
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 2100,
          }}
        >
          Filed! Feature request submitted.
        </div>
      )}
    </>
  );
};

export default SuggestionCapture;
