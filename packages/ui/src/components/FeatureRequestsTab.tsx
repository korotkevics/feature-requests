import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Badge, Modal, Form, Spinner, Tabs, Tab } from 'react-bootstrap';
import { Client } from '@stomp/stompjs';
import { RequestChatPreview } from './RequestChatPreview';
import FeatureRequestModal, {
  COMMIT_PUSH_POSTFIX,
  hasCommitPushPostfix,
  stripCommitPushPostfix,
  withCommitPushPostfix,
  type FeatureRequestFormValues,
} from './FeatureRequestModal';
import RequestsTable, {
  EMPTY_TABLE_FILTERS,
  type RequestsTableColumn,
  type RequestsTableFilters,
} from './RequestsTable';
import ReopenModal from './ReopenModal';
import {
  configureFeatureRequests,
  getFeatureRequestsBaseUrl,
  FeatureRequest,
  Page,
  RequestAccuracy,
  RequestSubTab,
  fetchActiveRequests,
  fetchStagedRequests,
  fetchCompletedRequests,
  fetchDistinctStatuses,
  fetchRequestSettings,
  updateRequestSettings,
  fetchRequestAccuracy,
  createFeatureRequest,
  updateFeatureRequest,
  reorderFeatureRequests,
  verifyFeatureRequest,
  reopenFeatureRequest,
  moveFeatureRequest,
  setFeatureRequestHold,
  deleteFeatureRequest,
  statusBadgeVariant,
} from '../api/featureRequestApi';

const ACTIVE_STATUSES = ['OPEN', 'IN_PROGRESS', 'REOPENED', 'TIMED_OUT'];
const DONE_STATUSES = ['HUMAN_VERIFIED'];

/** Debounces a filter input so each keystroke does not fire a server request. */
const useDebouncedValue = (value: string, delay = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value.trim()), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
};

const useTableFilterState = () => {
  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState<RequestsTableFilters>(EMPTY_TABLE_FILTERS);
  const debouncedFeature = useDebouncedValue(filters.feature);
  const debouncedDesc = useDebouncedValue(filters.description);
  const debouncedFeedback = useDebouncedValue(filters.feedback);

  useEffect(() => {
    setPage(0);
  }, [debouncedFeature, debouncedDesc, debouncedFeedback, filters.status]);

  const setFilter = useCallback((field: keyof RequestsTableFilters, value: string) => {
    setFilters((prev) => ({ ...prev, [field]: value }));
    if (field === 'status') setPage(0);
  }, []);

  const clear = useCallback(() => {
    setFilters(EMPTY_TABLE_FILTERS);
    setPage(0);
  }, []);

  const isFiltering =
    debouncedFeature !== '' ||
    debouncedDesc !== '' ||
    debouncedFeedback !== '' ||
    filters.status !== '';

  return {
    page,
    setPage,
    filters,
    debouncedFeature,
    debouncedDesc,
    debouncedFeedback,
    setFilter,
    clear,
    isFiltering,
  };
};

const DESCRIPTION_PREVIEW_CHARS = 140;
const FEEDBACK_PREVIEW_CHARS = 100;
const PAGE_SIZE = 10;

const MARKDOWN_IMAGE_RE = /!\[([^\]]*)\]\(([^)]+)\)/g;

const truncate = (text: string | undefined): string => {
  if (!text) return '—';
  const cleaned = text.replace(MARKDOWN_IMAGE_RE, (_m, alt) => `[image${alt ? `: ${alt}` : ''}]`);
  return cleaned.length > DESCRIPTION_PREVIEW_CHARS ? cleaned.slice(0, DESCRIPTION_PREVIEW_CHARS) + '…' : cleaned;
};

const formatDate = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const SUB_TAB_STORAGE_KEY = 'feature-requests:lastSubTab';
const isSubTab = (v: unknown): v is RequestSubTab =>
  v === 'active' || v === 'staged' || v === 'completed';

const getInitialSubTab = (): RequestSubTab => {
  if (typeof window === 'undefined') return 'active';
  const urlSubTab = new URLSearchParams(window.location.search).get('subTab');
  if (isSubTab(urlSubTab)) return urlSubTab;
  try {
    const stored = window.localStorage?.getItem(SUB_TAB_STORAGE_KEY);
    if (isSubTab(stored)) return stored;
  } catch {
    // Ignore storage access errors
  }
  return 'active';
};

const emptyPage = <T,>(): Page<T> => ({ content: [], totalPages: 0, totalElements: 0, number: 0, size: PAGE_SIZE });

export { COMMIT_PUSH_POSTFIX, hasCommitPushPostfix, stripCommitPushPostfix, withCommitPushPostfix };

/** Copies text using the async Clipboard API with a textarea execCommand fallback. */
const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
};

export interface FeatureRequestsTabProps {
  project?: string;
  apiBaseUrl?: string;
  wsUrl?: string;
  /** Optional map of project tag -> base URL (e.g. { 'my-app': 'http://my-app.localhost' }) for Feature column links. */
  projectUrls?: Record<string, string>;
}

export const FeatureRequestsTab: React.FC<FeatureRequestsTabProps> = ({
  project,
  apiBaseUrl,
  wsUrl,
  projectUrls,
} = {}) => {
  if (apiBaseUrl || project !== undefined) {
    configureFeatureRequests({ baseUrl: apiBaseUrl, project });
  }
  const [active, setActive] = useState<Page<FeatureRequest>>(emptyPage());
  const [staged, setStaged] = useState<Page<FeatureRequest>>(emptyPage());
  const [completed, setCompleted] = useState<Page<FeatureRequest>>(emptyPage());
  const activeTab = useTableFilterState();
  const stagedTab = useTableFilterState();
  const completedTab = useTableFilterState();
  const [globalStatuses, setGlobalStatuses] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<RequestSubTab>(getInitialSubTab);
  const [busyId, setBusyId] = useState<number | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<FeatureRequest | null>(null);
  const [allowedParallelization, setAllowedParallelization] = useState(1);
  const [timeoutMinutes, setTimeoutMinutes] = useState(180);
  const [timeoutDraft, setTimeoutDraft] = useState('180');
  const [reopenToBottom, setReopenToBottom] = useState(false);
  const [accuracy, setAccuracy] = useState<RequestAccuracy | null>(null);

  const [zoomed, setZoomed] = useState<FeatureRequest | null>(null);
  const [reopenTarget, setReopenTarget] = useState<FeatureRequest | null>(null);

  const [dragId, setDragId] = useState<number | null>(null);
  /** Insertion point previewed while dragging: the edge of the row the drop would land at. */
  const [dropTarget, setDropTarget] = useState<{ id: number; edge: 'before' | 'after' } | null>(null);
  const [live, setLive] = useState(false);
  const [copiedUuid, setCopiedUuid] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadRef = useRef<(() => Promise<void>) | null>(null);
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const pendingReloadRef = useRef(false);
  const activeSectionRef = useRef<HTMLHeadingElement | null>(null);
  const stagedSectionRef = useRef<HTMLHeadingElement | null>(null);
  const completedSectionRef = useRef<HTMLHeadingElement | null>(null);
  const pendingScrollRef = useRef<'active' | 'staged' | 'completed' | null>(null);
  const [scrollTrigger, setScrollTrigger] = useState(0);

  // Live-cast statuses: the backend broadcasts every mutation on this topic
  // (agent advancing via the CLI included), so both tables refresh instantly.
  useEffect(() => {
    const client = new Client({
      brokerURL: wsUrl || (() => {
        const base = getFeatureRequestsBaseUrl();
        if (base.startsWith('http://') || base.startsWith('https://')) {
          const u = new URL(base);
          return `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}/ws-requests`;
        }
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        return `${proto}//${window.location.host}/ws-requests`;
      })(),
      onConnect: () => {
        client.subscribe('/topic/requests', () => {
          loadRef.current?.();
        });
        setLive(true);
      },
      onDisconnect: () => setLive(false),
    });
    client.activate();
    return () => {
      client.deactivate();
    };
  }, []);

  // Distinct statuses present globally (not page-local) for the dropdowns.
  useEffect(() => {
    fetchDistinctStatuses().then(setGlobalStatuses).catch(() => {});
  }, []);

  const activeStatusOptions = globalStatuses.length
    ? globalStatuses.filter((s) => ACTIVE_STATUSES.includes(s))
    : [...ACTIVE_STATUSES];
  const completedStatusOptions = globalStatuses.length
    ? globalStatuses.filter((s) => DONE_STATUSES.includes(s))
    : [...DONE_STATUSES];
  const dailyCompleted = React.useMemo(() => {
    if (accuracy?.dailyCompleted && accuracy.dailyCompleted.length > 0) {
      return [...accuracy.dailyCompleted].sort((a, b) => a.date.localeCompare(b.date));
    }
    const counts = new Map<string, number>();
    for (const r of completed.content) {
      const raw = r.completedAt || r.updatedAt || r.createdAt;
      if (!raw) continue;
      const date = raw.slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        counts.set(date, (counts.get(date) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, count]) => ({ date, count }));
  }, [accuracy, completed.content]);

  const executeLoad = useCallback(async () => {
    try {
      const [a, s, c, settings] = await Promise.all([
        fetchActiveRequests(activeTab.page, PAGE_SIZE, {
          feature: activeTab.debouncedFeature || undefined,
          description: activeTab.debouncedDesc || undefined,
          status: activeTab.filters.status || undefined,
          project: project || undefined,
        }),
        fetchStagedRequests(stagedTab.page, PAGE_SIZE, {
          feature: stagedTab.debouncedFeature || undefined,
          description: stagedTab.debouncedDesc || undefined,
          feedback: stagedTab.debouncedFeedback || undefined,
          project: project || undefined,
        }),
        fetchCompletedRequests(completedTab.page, PAGE_SIZE, {
          feature: completedTab.debouncedFeature || undefined,
          description: completedTab.debouncedDesc || undefined,
          feedback: completedTab.debouncedFeedback || undefined,
          status: completedTab.filters.status || undefined,
          project: project || undefined,
        }),
        Promise.resolve(fetchRequestSettings?.()).catch(() => undefined),
      ]);
      setActive(a);
      setStaged(s);
      setCompleted(c);
      if (activeTab.page > 0 && a.content.length === 0) {
        const clamped = Math.max(0, a.totalPages - 1);
        if (clamped < activeTab.page) activeTab.setPage(clamped);
      }
      if (stagedTab.page > 0 && s.content.length === 0) {
        const clamped = Math.max(0, s.totalPages - 1);
        if (clamped < stagedTab.page) stagedTab.setPage(clamped);
      }
      if (completedTab.page > 0 && c.content.length === 0) {
        const clamped = Math.max(0, c.totalPages - 1);
        if (clamped < completedTab.page) completedTab.setPage(clamped);
      }
      if (pendingScrollRef.current) {
        setScrollTrigger((n) => n + 1);
      }
      if (settings && typeof settings.allowedParallelization === 'number') {
        setAllowedParallelization(settings.allowedParallelization);
      }
      if (settings && typeof settings.timeoutMinutes === 'number') {
        setTimeoutMinutes(settings.timeoutMinutes);
        setTimeoutDraft(String(settings.timeoutMinutes));
      }
      if (settings && typeof settings.reopenToBottom === 'boolean') {
        setReopenToBottom(settings.reopenToBottom);
      }
      Promise.resolve(fetchRequestAccuracy?.(project)).then((acc) => {
        if (acc && typeof acc.accuracyPct === 'number') {
          setAccuracy(acc);
        }
      }).catch(() => {});
    } catch {
      setError('Failed to load feature requests.');
    } finally {
      setLoading(false);
    }
  }, [
    project,
    activeTab.page, activeTab.debouncedFeature, activeTab.debouncedDesc, activeTab.filters.status,
    stagedTab.page, stagedTab.debouncedFeature, stagedTab.debouncedDesc, stagedTab.debouncedFeedback,
    completedTab.page, completedTab.debouncedFeature, completedTab.debouncedDesc, completedTab.debouncedFeedback, completedTab.filters.status,
  ]);

  const executeLoadRef = useRef(executeLoad);
  executeLoadRef.current = executeLoad;

  // Coalesce overlapping load() calls (e.g. a mutation's reload + its WebSocket echo)
  // so at most one in-flight load and one trailing reload run.
  const load = useCallback(() => {
    if (inFlightLoadRef.current) {
      pendingReloadRef.current = true;
      return inFlightLoadRef.current;
    }
    const run = (async () => {
      try {
        do {
          pendingReloadRef.current = false;
          await executeLoadRef.current();
        } while (pendingReloadRef.current);
      } finally {
        inFlightLoadRef.current = null;
      }
    })();
    inFlightLoadRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    loadRef.current = load;
    load();
  }, [executeLoad, load]);

  // Keep the paginated table in view after its rows update (preventing a shorter
  // page from leaving the viewport scrolled down into the other table).
  useEffect(() => {
    if (pendingScrollRef.current === 'active') {
      pendingScrollRef.current = null;
      activeSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    } else if (pendingScrollRef.current === 'staged') {
      pendingScrollRef.current = null;
      stagedSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    } else if (pendingScrollRef.current === 'completed') {
      pendingScrollRef.current = null;
      completedSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }
  }, [scrollTrigger]);

  const handleActivePageChange = (page: number) => {
    if (page === activeTab.page) return;
    pendingScrollRef.current = 'active';
    activeTab.setPage(page);
  };

  const handleStagedPageChange = (page: number) => {
    if (page === stagedTab.page) return;
    pendingScrollRef.current = 'staged';
    stagedTab.setPage(page);
  };

  const handleCompletedPageChange = (page: number) => {
    if (page === completedTab.page) return;
    pendingScrollRef.current = 'completed';
    completedTab.setPage(page);
  };

  const runAction = async (id: number | 'new', fn: () => Promise<unknown>, done?: () => void) => {
    setBusyId(id);
    setError(null);
    try {
      await fn();
      await load();
      done?.();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'Action failed. The backend refused the transition.');
    } finally {
      setBusyId(null);
    }
  };

  const openAdd = () => {
    setEditing(null);
    setShowForm(true);
  };

  const openEdit = (r: FeatureRequest) => {
    setEditing(r);
    setShowForm(true);
  };

  const saveForm = (values: FeatureRequestFormValues) =>
    runAction(editing ? editing.id : 'new', async () => {
      if (editing) {
        await updateFeatureRequest(editing.id, values);
      } else {
        await createFeatureRequest(
          values.feature,
          values.description,
          values.parallelizable,
          values.straightToCompleted,
          project,
        );
        window.dispatchEvent(new CustomEvent('feature-requests:created'));
      }
    });

  const handleParallelizationChange = async (value: number) => {
    const next = Math.max(1, Number.isFinite(value) ? Math.floor(value) : 1);
    setAllowedParallelization(next);
    try {
      const saved = await updateRequestSettings({ allowedParallelization: next });
      if (saved && typeof saved.allowedParallelization === 'number') {
        setAllowedParallelization(saved.allowedParallelization);
      }
      if (saved && typeof saved.timeoutMinutes === 'number') {
        setTimeoutMinutes(saved.timeoutMinutes);
        setTimeoutDraft(String(saved.timeoutMinutes));
      }
    } catch {
      setError('Failed to save parallelization setting.');
    }
  };

  const commitTimeoutDraft = async () => {
    const parsed = Number(timeoutDraft);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setTimeoutDraft(String(timeoutMinutes));
      return;
    }
    const next = Math.min(10080, Math.max(1, Math.floor(parsed)));
    setTimeoutMinutes(next);
    setTimeoutDraft(String(next));
    if (next === timeoutMinutes) {
      return;
    }
    try {
      const saved = await updateRequestSettings({ timeoutMinutes: next });
      if (saved && typeof saved.timeoutMinutes === 'number') {
        setTimeoutMinutes(saved.timeoutMinutes);
        setTimeoutDraft(String(saved.timeoutMinutes));
      }
    } catch {
      setError('Failed to save timeout setting.');
    }
  };

  const handleReopenToBottomChange = async (checked: boolean) => {
    setReopenToBottom(checked);
    try {
      const saved = await updateRequestSettings({ reopenToBottom: checked });
      if (saved && typeof saved.reopenToBottom === 'boolean') {
        setReopenToBottom(saved.reopenToBottom);
      }
    } catch {
      setError('Failed to save reopen priority setting.');
    }
  };

  const canReopen = (r: FeatureRequest) => r.status === 'COMPLETED' || r.status === 'HUMAN_VERIFIED';

  const handleReopen = async (id: number, comment: string | undefined, noPenalty: boolean) => {
    setBusyId(id);
    try {
      await reopenFeatureRequest(id, comment, noPenalty);
    } catch (e) {
      setBusyId(null);
      throw e;
    }
    activeTab.setPage(0);
    try {
      await load();
    } catch {
      setError('Reopened, but refreshing the list failed.');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = (r: FeatureRequest) => {
    if (window.confirm(`Delete request "${r.feature}"?`)) {
      runAction(r.id, () => deleteFeatureRequest(r.id));
    }
  };

  /** Top or bottom half of the hovered row: the drop lands before/after it. */
  const edgeOf = (e: React.DragEvent, el: HTMLElement): 'before' | 'after' => {
    const rect = el.getBoundingClientRect();
    return e.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
  };

  const saveOrder = async (ids: number[]) => {
    setBusyId(dragId);
    setError(null);
    try {
      await reorderFeatureRequests(ids);
      await load();
    } catch {
      setError('Could not save the new order.');
      await load();
    } finally {
      setBusyId(null);
      setDragId(null);
      setDropTarget(null);
    }
  };

  /** Drop the dragged row at the previewed edge of the target row; persists via POST /order. */
  const dropAt = async (targetId: number, edge: 'before' | 'after') => {
    if (!project || dragId === null || dragId === targetId) {
      setDragId(null);
      setDropTarget(null);
      return;
    }
    const all = await fetchActiveRequests(0, 1000, { project: project || undefined });
    const ids = all.content.map((r) => r.id).filter((id) => id !== dragId);
    const at = ids.indexOf(targetId);
    ids.splice(at < 0 ? ids.length : at + (edge === 'after' && at >= 0 ? 1 : 0), 0, dragId);
    await saveOrder(ids);
  };

  /** Drop below the last row (released on the table's empty space); persists via POST /order. */
  const dropAtEnd = async () => {
    if (!project || dragId === null) return;
    const all = await fetchActiveRequests(0, 1000, { project: project || undefined });
    const ids = all.content.map((r) => r.id).filter((id) => id !== dragId);
    ids.push(dragId);
    await saveOrder(ids);
  };

  const NEON_DROP_COLOR = '#39ff14';

  const dropEdgeOfRow = (id: number): 'before' | 'after' | undefined => {
    if (!dropTarget || dropTarget.id !== id || dragId === id) return undefined;
    return dropTarget.edge;
  };

  /**
   * Neon accent line + glow on the edge the drop would land at. Paired with cell-level
   * CSS (`tr.drop-edge-before > td`, `tr.drop-edge-after > td`) so Bootstrap's cell
   * background/box-shadow never obscures the neon indicator.
   */
  const edgeStyle = (id: number): React.CSSProperties | undefined => {
    const edge = dropEdgeOfRow(id);
    if (!edge) return undefined;
    return {
      boxShadow:
        edge === 'before'
          ? `inset 0 3px 0 ${NEON_DROP_COLOR}, 0 -2px 8px ${NEON_DROP_COLOR}`
          : `inset 0 -3px 0 ${NEON_DROP_COLOR}, 0 2px 8px ${NEON_DROP_COLOR}`,
    };
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyUuid = async (e: React.MouseEvent, uuid: string) => {
    e.stopPropagation();
    const ok = await copyToClipboard(uuid);
    if (ok) {
      setCopiedUuid(uuid);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedUuid(null), 1500);
    }
  };

  const renderUuid = (uuid?: string) => {
    if (!uuid) return <span className="text-muted">—</span>;
    const isCopied = copiedUuid === uuid;
    return (
      <span className="d-inline-flex align-items-center gap-1 text-nowrap">
        <code
          className="small text-muted user-select-all"
          style={{ cursor: 'pointer' }}
          title={`${uuid} (click to copy)`}
          onClick={(e) => handleCopyUuid(e, uuid)}
        >
          {uuid.slice(0, 8)}
        </code>
        <Button
          variant="link"
          size="sm"
          className={`p-0 d-inline-flex align-items-center text-decoration-none ${isCopied ? 'text-success' : 'text-muted'}`}
          title={isCopied ? 'Copied!' : `Copy ${uuid}`}
          aria-label={isCopied ? `Copied ${uuid}` : `Copy ID ${uuid}`}
          onClick={(e) => handleCopyUuid(e, uuid)}
        >
          {isCopied ? (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M4 1.5H3a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3.5a2 2 0 0 0-2-2h-1v1h1a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1h1v-1z" />
              <path d="M9.5 1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h3zm-3-1A1.5 1.5 0 0 0 5 1.5v1A1.5 1.5 0 0 0 6.5 4h3A1.5 1.5 0 0 0 11 2.5v-1A1.5 1.5 0 0 0 9.5 0h-3z" />
            </svg>
          )}
        </Button>
      </span>
    );
  };

  const renderFeature = (feature: string, reqProject?: string) => {
    const key = (reqProject || project || 'default').trim();
    const base = projectUrls?.[key]?.replace(/\/+$/, '');
    if (!base) return feature;
    return (
      <span className="d-inline-flex align-items-center gap-1">
        <span>{feature}</span>
        <a
          href={base}
          target="_blank"
          rel="noopener noreferrer"
          className="text-muted d-inline-flex align-items-center text-decoration-none"
          title={`Open ${feature} in new tab`}
          aria-label={`Open ${feature} in new tab`}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M8.636 3.5a.5.5 0 0 0-.5-.5H1.5A1.5 1.5 0 0 0 0 4.5v10A1.5 1.5 0 0 0 1.5 16h10a1.5 1.5 0 0 0 1.5-1.5V7.864a.5.5 0 0 0-1 0V14.5a.5.5 0 0 1-.5.5h-10a.5.5 0 0 1-.5-.5v-10a.5.5 0 0 1 .5-.5h6.636a.5.5 0 0 0 .5-.5z"
            />
            <path
              fillRule="evenodd"
              d="M16 .5a.5.5 0 0 0-.5-.5h-5a.5.5 0 0 0 0 1h3.793L6.146 9.146a.5.5 0 1 0 .708.708L15 1.707V5.5a.5.5 0 0 0 1 0v-5z"
            />
          </svg>
        </a>
      </span>
    );
  };

  const renderDescription = (r: FeatureRequest) => {
    const hasImage = Boolean(r.description && /!\[[^\]]*\]\([^)]+\)/.test(r.description));
    return (
      <>
        <span className="text-muted">{truncate(r.description)}</span>{' '}
        {r.description && (r.description.length > DESCRIPTION_PREVIEW_CHARS || hasImage) && (
          <Button
            variant="link"
            size="sm"
            className="p-0 align-baseline"
            title="Show full description"
            onClick={() => setZoomed(r)}
          >
            🔍
          </Button>
        )}
      </>
    );
  };

  const isReopenedRow = (r: FeatureRequest) =>
    r.status === 'REOPENED' ||
    (r.reopenCount ?? 0) > 0 ||
    Boolean(r.lastReopenNoPenalty) ||
    Boolean(r.description && r.description.includes('**Reopened**'));

  /** Status badge doubles as its column's filter: click to show only that status. */
  const renderStatus = (r: FeatureRequest, filterByStatus: (s: string) => void) => (
    <>
      <Badge
        bg={statusBadgeVariant[r.status]}
        text={r.status === 'REOPENED' ? 'dark' : undefined}
        className="d-inline-flex align-items-center"
        style={{ cursor: 'pointer' }}
        title={`Show only ${r.status.replace('_', ' ')}`}
        onClick={() => filterByStatus(r.status)}
      >
        {r.status === 'IN_PROGRESS' && (
          <Spinner animation="border" size="sm" className="me-1" style={{ width: 10, height: 10, borderWidth: 1 }} />
        )}
        {r.status.replace('_', ' ')}
      </Badge>{' '}
      {r.onHold && <Badge bg="warning" text="dark">On hold</Badge>}
    </>
  );

  /** Read-only agent completion report: truncated preview opening the same zoom view. */
  const renderFeedback = (r: FeatureRequest) => {
    if (!r.completionFeedback) return <span className="text-muted">—</span>;
    const full = r.completionFeedback;
    const preview = full.length > FEEDBACK_PREVIEW_CHARS ? full.slice(0, FEEDBACK_PREVIEW_CHARS) + '…' : full;
    return (
      <>
        <span className="text-muted fst-italic">{preview}</span>{' '}
        <Button
          variant="link"
          size="sm"
          className="p-0 align-baseline"
          title="Show full completion feedback"
          onClick={() => setZoomed(r)}
        >
          🔍
        </Button>
      </>
    );
  };

  const canReorder = Boolean(project);

  const uuidColumn: RequestsTableColumn = {
    key: 'id',
    header: 'ID',
    headerStyle: { width: '115px' },
    cellClassName: 'align-middle',
    renderCell: (r) => renderUuid(r.uuid),
  };

  const projectColumn: RequestsTableColumn = {
    key: 'project',
    header: 'Project',
    headerStyle: { width: '130px' },
    cellClassName: 'align-middle',
    renderCell: (r) => <Badge bg="secondary" className="fw-normal">{r.project || 'default'}</Badge>,
  };

  const createdColumn: RequestsTableColumn = {
    key: 'createdAt',
    header: 'Created',
    headerStyle: { width: '135px' },
    cellClassName: 'align-middle small text-muted',
    renderCell: (r) => formatDate(r.createdAt),
  };

  const completedColumn: RequestsTableColumn = {
    key: 'completedAt',
    header: 'Completed',
    headerStyle: { width: '135px' },
    cellClassName: 'align-middle small text-muted',
    renderCell: (r) => formatDate(r.completedAt || r.updatedAt),
  };

  const featureColumn = (width: string, toggleAriaLabel: string, inputAriaLabel: string): RequestsTableColumn => ({
    key: 'feature',
    header: 'Feature',
    headerStyle: { width },
    filter: { kind: 'text', field: 'feature', toggleAriaLabel, inputAriaLabel },
    cellClassName: 'align-middle fw-semibold',
    renderCell: (r) => renderFeature(r.feature, r.project),
  });

  const descriptionColumn = (toggleAriaLabel: string, inputAriaLabel: string): RequestsTableColumn => ({
    key: 'description',
    header: 'Description',
    filter: { kind: 'text', field: 'description', toggleAriaLabel, inputAriaLabel },
    cellClassName: 'align-middle',
    renderCell: (r) => renderDescription(r),
  });

  const feedbackColumn = (toggleAriaLabel: string, inputAriaLabel: string): RequestsTableColumn => ({
    key: 'feedback',
    header: 'Feedback',
    headerStyle: { width: '22%' },
    filter: { kind: 'text', field: 'feedback', toggleAriaLabel, inputAriaLabel },
    cellClassName: 'align-middle',
    renderCell: (r) => renderFeedback(r),
  });

  const renderEditDeleteButtons = (r: FeatureRequest) => (
    <>
      <Button variant="outline-secondary" size="sm" className="me-1 mb-1" onClick={() => openEdit(r)}>
        Edit
      </Button>
      <Button
        variant="outline-danger"
        size="sm"
        className="mb-1"
        disabled={busyId !== null}
        onClick={() => confirmDelete(r)}
      >
        🗑
      </Button>
    </>
  );

  const activeColumns: RequestsTableColumn[] = [
    {
      key: 'reorder',
      headerStyle: { width: '30px' },
      headerAriaLabel: 'Reorder',
      cellClassName: 'align-middle text-muted text-center',
      renderCell: (r) => (
        <span
          title={canReorder ? 'Drag to reorder' : 'Select a project to reorder'}
          draggable={canReorder && busyId === null}
          onDragStart={(e) => {
            if (!canReorder) {
              e.preventDefault();
              return;
            }
            if (e.dataTransfer) {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData?.('text/plain', String(r.id));
            }
            setDragId(r.id);
            setDropTarget(null);
          }}
          onDragEnd={() => {
            setDragId(null);
            setDropTarget(null);
          }}
          style={{ cursor: canReorder ? 'grab' : 'not-allowed', opacity: canReorder ? 1 : 0.4, display: 'inline-block', width: '100%' }}
        >
          ⋮⋮
        </span>
      ),
    },
    {
      key: 'priority',
      header: '#',
      headerStyle: { width: '50px' },
      cellClassName: 'align-middle fw-bold',
      renderCell: (r) => r.priority ?? '—',
    },
    uuidColumn,
    projectColumn,
    featureColumn('25%', 'Search feature column', 'Filter active by feature'),
    descriptionColumn('Search description column', 'Filter active by description'),
    {
      key: 'status',
      header: 'Status',
      headerStyle: { width: '130px' },
      filter: {
        kind: 'status',
        field: 'status',
        toggleAriaLabel: 'Filter active by status',
        selectAriaLabel: 'Active status value',
        options: activeStatusOptions,
      },
      cellClassName: 'align-middle',
      renderCell: (r) => (
        <>
          {renderStatus(r, (s) => activeTab.setFilter('status', s))}{' '}
          {r.completionFeedback && (
            <Button
              variant="link"
              size="sm"
              className="p-0 align-baseline text-decoration-none"
              title="Completion feedback from the agent — click to read"
              onClick={() => setZoomed(r)}
            >
              💬
            </Button>
          )}
        </>
      ),
    },
    {
      key: 'parallelizable',
      header: 'Parallelizable',
      headerStyle: { width: '105px' },
      cellClassName: 'align-middle',
      renderCell: (r) => (
        <Form.Check
          type="switch"
          id={`parallelizable-${r.id}`}
          checked={r.parallelizable ?? true}
          disabled={busyId !== null}
          aria-label={`Parallelizable ${r.feature}`}
          title={(r.parallelizable ?? true) ? 'Parallelizable: On (can run with other jobs)' : 'Parallelizable: Off (must run individually)'}
          onChange={() =>
            runAction(r.id, () =>
              updateFeatureRequest(r.id, { parallelizable: !(r.parallelizable ?? true) }),
            )
          }
        />
      ),
    },
    createdColumn,
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'text-end',
      headerStyle: { width: '280px' },
      isClearColumn: true,
      cellClassName: 'text-end align-middle',
      renderCell: (r, idx) => {
        const globalIndex = active.number * active.size + idx;
        const isFirst = globalIndex === 0;
        const isLast = globalIndex === active.totalElements - 1;
        return (
          <>
            <Button
              variant="outline-secondary"
              size="sm"
              className="me-1 mb-1"
              disabled={!canReorder || busyId !== null || isFirst}
              title={canReorder ? 'Move to top (highest priority)' : 'Select a project to reorder'}
              onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'top'))}
            >
              ⏫
            </Button>
            <Button
              variant="outline-secondary"
              size="sm"
              className="me-1 mb-1"
              disabled={!canReorder || busyId !== null || isFirst}
              title={canReorder ? 'Move up' : 'Select a project to reorder'}
              onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'up'))}
            >
              ↑
            </Button>
            <Button
              variant="outline-secondary"
              size="sm"
              className="me-1 mb-1"
              disabled={!canReorder || busyId !== null || isLast}
              title={canReorder ? 'Move down' : 'Select a project to reorder'}
              onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'down'))}
            >
              ↓
            </Button>
            <Button
              variant="outline-secondary"
              size="sm"
              className="me-1 mb-1"
              disabled={!canReorder || busyId !== null || isLast}
              title={canReorder ? 'Move to bottom (lowest priority)' : 'Select a project to reorder'}
              onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'bottom'))}
            >
              ⏬
            </Button>
            <Button
              variant={r.onHold ? 'outline-success' : 'outline-warning'}
              size="sm"
              className="me-1 mb-1"
              disabled={busyId !== null}
              title={r.onHold ? 'Release from hold' : 'Put on hold'}
              onClick={() => runAction(r.id, () => setFeatureRequestHold(r.id, !r.onHold))}
            >
              {r.onHold ? 'Release' : 'Hold'}
            </Button>
            {renderEditDeleteButtons(r)}
          </>
        );
      },
    },
  ];

  const stagedColumns: RequestsTableColumn[] = [
    uuidColumn,
    projectColumn,
    featureColumn('22%', 'Search staged feature column', 'Filter staged by feature'),
    descriptionColumn('Search staged description column', 'Filter staged by description'),
    feedbackColumn('Search staged feedback column', 'Filter staged by feedback'),
    {
      key: 'status',
      header: 'Status',
      headerStyle: { width: '130px' },
      cellClassName: 'align-middle',
      renderCell: (r) => renderStatus(r, () => {}),
    },
    createdColumn,
    completedColumn,
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'text-end',
      headerStyle: { width: '280px' },
      isClearColumn: true,
      cellClassName: 'text-end align-middle',
      renderCell: (r) => (
        <>
          <Button
            variant="outline-success"
            size="sm"
            className="me-1 mb-1"
            disabled={busyId !== null}
            title="Mark as human verified (moves to Completed)"
            onClick={() => runAction(r.id, () => verifyFeatureRequest(r.id))}
          >
            Verify
          </Button>
          {canReopen(r) && (
            <Button
              variant="outline-info"
              size="sm"
              className="me-1 mb-1"
              disabled={busyId !== null}
              title="Send back for rework (moves to top of Active)"
              onClick={() => setReopenTarget(r)}
            >
              Reopen
            </Button>
          )}
          {renderEditDeleteButtons(r)}
        </>
      ),
    },
  ];

  const completedColumns: RequestsTableColumn[] = [
    uuidColumn,
    projectColumn,
    featureColumn('22%', 'Search completed feature column', 'Filter completed by feature'),
    descriptionColumn('Search completed description column', 'Filter completed by description'),
    feedbackColumn('Search completed feedback column', 'Filter completed by feedback'),
    {
      key: 'status',
      header: 'Status',
      headerStyle: { width: '130px' },
      filter: {
        kind: 'status',
        field: 'status',
        toggleAriaLabel: 'Filter completed by status',
        selectAriaLabel: 'Completed status value',
        options: completedStatusOptions,
      },
      cellClassName: 'align-middle',
      renderCell: (r) => renderStatus(r, (s) => completedTab.setFilter('status', s)),
    },
    createdColumn,
    completedColumn,
    {
      key: 'actions',
      header: 'Actions',
      headerClassName: 'text-end',
      headerStyle: { width: '220px' },
      isClearColumn: true,
      cellClassName: 'text-end align-middle',
      renderCell: (r) => (
        <>
          {canReopen(r) && (
            <Button
              variant="outline-info"
              size="sm"
              className="me-1 mb-1"
              disabled={busyId !== null}
              title="Send back for rework (moves to top of Active)"
              onClick={() => setReopenTarget(r)}
            >
              Reopen
            </Button>
          )}
          {renderEditDeleteButtons(r)}
        </>
      ),
    },
  ];

  if (loading) {
    return (
      <div className="text-center p-4">
        <Spinner animation="border" size="sm" /> Loading requests…
      </div>
    );
  }

  return (
    <div style={{ overflowAnchor: 'none' }}>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div className="d-flex flex-wrap align-items-center gap-2 text-muted small flex-grow-1" style={{ minWidth: 0 }}>
          <span>
            {active.totalElements} active · {completed.totalElements} completed · newest activity first
          </span>
          <style>{`
            @keyframes pulseLiveDot { 0%, 100% { transform: scale(0.9); opacity: 0.7; } 50% { transform: scale(1.25); opacity: 1; } }
            tr.drop-edge-before > td {
              box-shadow: inset 0 3px 0 #39ff14, inset 0 10px 12px -4px rgba(57, 255, 20, 0.45), inset 0 0 0 9999px var(--bs-table-accent-bg) !important;
              border-top-color: #39ff14 !important;
            }
            tr.drop-edge-after > td {
              box-shadow: inset 0 -3px 0 #39ff14, inset 0 -10px 12px -4px rgba(57, 255, 20, 0.45), inset 0 0 0 9999px var(--bs-table-accent-bg) !important;
              border-bottom-color: #39ff14 !important;
            }
          `}</style>
          <Badge
            bg={live ? 'success' : 'secondary'}
            className="d-inline-flex align-items-center gap-1 fw-normal"
            style={{ fontSize: '0.72rem' }}
            title={live ? 'Statuses update live via WebSocket' : 'Live updates unavailable — reload to refresh'}
          >
            <span
              style={{
                fontSize: '0.55rem',
                display: 'inline-block',
                animation: live ? 'pulseLiveDot 1.8s ease-in-out infinite' : undefined,
              }}
            >
              {live ? '●' : '○'}
            </span>
            {live ? 'Live (WS)' : 'Connecting'}
          </Badge>
          {accuracy && (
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
          )}
        </div>
        <div className="d-flex align-items-center gap-2 flex-shrink-0 flex-wrap">
          <Form.Check
            type="switch"
            id="reopen-to-bottom-switch"
            label="Reopen to bottom"
            checked={reopenToBottom}
            onChange={(e) => handleReopenToBottomChange(e.target.checked)}
            className="mb-0 small text-muted me-2"
            title="Move reopened requests to the bottom instead of the top of Active priority"
          />
          <Form.Label htmlFor="timeout-minutes-input" className="mb-0 small text-muted">
            Timeout (min):
          </Form.Label>
          <Form.Control
            id="timeout-minutes-input"
            type="number"
            min={1}
            max={10080}
            size="sm"
            style={{ width: '78px' }}
            value={timeoutDraft}
            onChange={(e) => setTimeoutDraft(e.target.value)}
            onBlur={() => void commitTimeoutDraft()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            title="Hot-loadable task timeout in minutes (persisted on blur or Enter, default 180)"
          />
          <Form.Label htmlFor="allowed-parallelization-input" className="mb-0 small text-muted">
            Max Parallel:
          </Form.Label>
          <Form.Control
            id="allowed-parallelization-input"
            type="number"
            min={1}
            max={20}
            size="sm"
            style={{ width: '68px' }}
            value={allowedParallelization}
            onChange={(e) => handleParallelizationChange(Number(e.target.value))}
            title="Allowed parallelization for agents (persisted in DB, default 1)"
          />
          <Button variant="success" size="sm" onClick={openAdd}>
            ➕ Add
          </Button>
        </div>
      </div>
      {error && <div className="alert alert-danger py-2">{error}</div>}

      <Tabs
        id="feature-requests-subtabs"
        activeKey={subTab}
        onSelect={(k) => {
          if (!isSubTab(k)) return;
          setSubTab(k);
          try {
            window.localStorage?.setItem(SUB_TAB_STORAGE_KEY, k);
          } catch {
            // Ignore storage access errors
          }
        }}
        className="mb-3"
      >
        <Tab
          eventKey="active"
          title={
            <span>
              Active <Badge bg="secondary" pill>{active.totalElements}</Badge>
            </span>
          }
        >
          <h6 ref={activeSectionRef} className="fw-bold mb-2">
            Active{' '}
            {activeTab.isFiltering && (
              <small className="text-muted fw-normal">
                ({active.totalElements} match{active.totalElements === 1 ? '' : 'es'})
              </small>
            )}
          </h6>
          <RequestsTable
            page={active}
            columns={activeColumns}
            filters={activeTab.filters}
            onFilterChange={activeTab.setFilter}
            onClearFilters={activeTab.clear}
            isFiltering={activeTab.isFiltering}
            onPageChange={handleActivePageChange}
            emptyMessage="Nothing active — use Add, or long-press anywhere in the app to file one with its location prefilled."
            tbodyProps={{
              onDragOver: (e) => {
                e.preventDefault();
              },
              onDragLeave: (e) => {
                const related = e.relatedTarget as Node | null;
                if (!related || !e.currentTarget.contains(related)) {
                  setDropTarget(null);
                }
              },
              onDrop: (e) => {
                e.preventDefault();
                setDropTarget(null);
                dropAtEnd();
              },
            }}
            rowProps={(r) => {
              const dropEdge = dropEdgeOfRow(r.id);
              const rowClasses = [r.onHold ? 'table-warning' : '', dropEdge ? `drop-edge-${dropEdge}` : '']
                .filter(Boolean)
                .join(' ');
              return {
                className: rowClasses,
                'data-drop-edge': dropEdge,
                style: edgeStyle(r.id),
                onDragEnter: (e) => {
                  e.preventDefault();
                  if (dragId !== null) {
                    if (dragId === r.id) {
                      setDropTarget(null);
                    } else {
                      setDropTarget({ id: r.id, edge: edgeOf(e, e.currentTarget) });
                    }
                  }
                },
                onDragOver: (e) => {
                  e.preventDefault();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  if (dragId !== null) {
                    if (dragId === r.id) {
                      if (dropTarget !== null) setDropTarget(null);
                    } else {
                      const edge = edgeOf(e, e.currentTarget);
                      if (!dropTarget || dropTarget.id !== r.id || dropTarget.edge !== edge) {
                        setDropTarget({ id: r.id, edge });
                      }
                    }
                  }
                },
                onDragLeave: (e) => {
                  const related = e.relatedTarget as Node | null;
                  if (!related || !e.currentTarget.contains(related)) {
                    setDropTarget((prev) => (prev?.id === r.id ? null : prev));
                  }
                },
                onDrop: (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const edge = edgeOf(e, e.currentTarget);
                  setDropTarget(null);
                  dropAt(r.id, edge);
                },
              };
            }}
          />
        </Tab>

        <Tab
          eventKey="staged"
          title={
            <span>
              Staged <Badge bg="secondary" pill>{staged.totalElements}</Badge>
            </span>
          }
        >
          <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
            <h6 ref={stagedSectionRef} className="fw-bold mb-0">
              Staged{' '}
              {stagedTab.isFiltering && (
                <small className="text-muted fw-normal">
                  ({staged.totalElements} match{staged.totalElements === 1 ? '' : 'es'})
                </small>
              )}
            </h6>
          </div>
          <RequestsTable
            page={staged}
            columns={stagedColumns}
            filters={stagedTab.filters}
            onFilterChange={stagedTab.setFilter}
            onClearFilters={stagedTab.clear}
            isFiltering={stagedTab.isFiltering}
            onPageChange={handleStagedPageChange}
            emptyMessage="Nothing staged for verification."
          />
        </Tab>

        <Tab
          eventKey="completed"
          title={
            <span>
              Completed <Badge bg="secondary" pill>{completed.totalElements}</Badge>
            </span>
          }
        >
          <h6 ref={completedSectionRef} className="fw-bold mb-2">
            Completed{' '}
            {completedTab.isFiltering && (
              <small className="text-muted fw-normal">
                ({completed.totalElements} match{completed.totalElements === 1 ? '' : 'es'})
              </small>
            )}
          </h6>
          {dailyCompleted.length > 0 && (() => {
            const svgW = 600;
            const svgH = 134;
            const margin = { top: 10, right: 16, bottom: 22, left: 32 };
            const plotW = svgW - margin.left - margin.right;
            const plotH = svgH - margin.top - margin.bottom;
            const maxCount = Math.max(1, ...dailyCompleted.map((d) => d.count));
            const yTicks = Array.from(new Set([0, Math.ceil(maxCount / 2), maxCount]));
            const slotW = plotW / dailyCompleted.length;
            const barW = Math.min(28, slotW * 0.65);
            const labelStep = Math.max(1, Math.ceil(dailyCompleted.length / 8));
            return (
              <div
                aria-label="Day by day completed count"
                data-daily-points={dailyCompleted.map((d) => `${d.date}:${d.count}`).join(',')}
                className="mb-3 p-2 bg-light border rounded"
                style={{ width: '100%', height: 150 }}
              >
                <svg
                  width="100%"
                  height="100%"
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="Day by day completed bar chart"
                >
                  {yTicks.map((tick) => {
                    const y = margin.top + plotH - (tick / maxCount) * plotH;
                    return (
                      <g key={tick}>
                        <line
                          x1={margin.left}
                          x2={svgW - margin.right}
                          y1={y}
                          y2={y}
                          stroke="#dee2e6"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={margin.left - 6}
                          y={y + 4}
                          fontSize={11}
                          fill="#6c757d"
                          textAnchor="end"
                        >
                          {tick}
                        </text>
                      </g>
                    );
                  })}
                  {dailyCompleted.map((d, idx) => {
                    const barH = (d.count / maxCount) * plotH;
                    const cx = margin.left + idx * slotW + slotW / 2;
                    const x = cx - barW / 2;
                    const y = margin.top + plotH - barH;
                    return (
                      <g key={d.date}>
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={3}
                          ry={3}
                          fill="#198754"
                        >
                          <title>{`${d.date}: ${d.count} completed`}</title>
                        </rect>
                        {(idx % labelStep === 0 || idx === dailyCompleted.length - 1) && (
                          <text
                            x={cx}
                            y={svgH - 5}
                            fontSize={11}
                            fill="#6c757d"
                            textAnchor="middle"
                          >
                            {d.date}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })()}
          <RequestsTable
            page={completed}
            columns={completedColumns}
            filters={completedTab.filters}
            onFilterChange={completedTab.setFilter}
            onClearFilters={completedTab.clear}
            isFiltering={completedTab.isFiltering}
            onPageChange={handleCompletedPageChange}
            emptyMessage="Nothing completed yet."
          />
        </Tab>
      </Tabs>

      {/* Add / Edit form */}
      <FeatureRequestModal
        show={showForm}
        onHide={() => setShowForm(false)}
        editingId={editing?.id ?? null}
        initialFeature={editing ? editing.feature : 'General'}
        initialDescription={editing?.description ?? ''}
        initialParallelizable={editing?.parallelizable ?? true}
        initialStraightToCompleted={editing?.straightToCompleted ?? false}
        isReopened={editing ? isReopenedRow(editing) : false}
        initialNoPenalty={Boolean(editing?.lastReopenNoPenalty)}
        submitLabel={editing ? 'Save' : 'Add'}
        onSubmit={saveForm}
      />

      <ReopenModal
        target={reopenTarget}
        busy={busyId !== null}
        onClose={() => setReopenTarget(null)}
        onReopen={handleReopen}
      />

      {/* Description zoom popup with rendered Markdown */}
      <Modal show={zoomed !== null} onHide={() => setZoomed(null)} size="lg" centered>
        <Modal.Header closeButton>
          <Modal.Title>{zoomed?.feature}</Modal.Title>
        </Modal.Header>
        <Modal.Body style={{ maxHeight: '70vh', overflowY: 'auto' }}>
          <RequestChatPreview
            description={zoomed?.description}
            completionFeedback={zoomed?.completionFeedback}
            createdAt={zoomed?.createdAt}
            completedAt={zoomed?.completedAt}
          />
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setZoomed(null)}>
            Close
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default FeatureRequestsTab;
