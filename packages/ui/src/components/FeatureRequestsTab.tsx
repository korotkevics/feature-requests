import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Table, Button, Badge, Modal, Form, Spinner, Alert, Tabs, Tab } from 'react-bootstrap';
import { LineChart, Line, YAxis, ResponsiveContainer, BarChart, Bar, XAxis, CartesianGrid, Tooltip } from 'recharts';
import { Client } from '@stomp/stompjs';
import { RequestChatPreview } from './RequestChatPreview';
import FeatureRequestModal, {
  COMMIT_PUSH_POSTFIX,
  hasCommitPushPostfix,
  stripCommitPushPostfix,
  withCommitPushPostfix,
  type FeatureRequestFormValues,
} from './FeatureRequestModal';
import CustomPagination from './CustomPagination';
import {
  configureFeatureRequests,
  getFeatureRequestsBaseUrl,
  FeatureRequest,
  Page,
  RequestAccuracy,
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

type FilterColumn = 'feature' | 'description' | 'feedback' | 'status';

const DESCRIPTION_PREVIEW_CHARS = 140;
const FEEDBACK_PREVIEW_CHARS = 100;
const PAGE_SIZE = 10;

const FEATURE_ROUTE_MAP: Record<string, string> = {
  overview: '/',
  detalisation: '/portfolio-detalization',
  detalization: '/portfolio-detalization',
  buckets: '/buckets',
  metrics: '/metrics',
  'return & risk': '/return-risk',
  benchmark: '/benchmark',
  'advanced charting': '/charting',
  'market condition': '/market-condition',
  'economic weather': '/economic-weather',
  sentiment: '/sentiment',
  'us observer': '/us-observer',
  'exchange rates': '/exchange-rates',
  'interest rates': '/interest-rates',
  news: '/news',
  gossips: '/gossips',
  alerts: '/alerts',
  notifications: '/notifications',
  arbitrage: '/arbitrage',
  magazine: '/magazine',
  'dividend calendar': '/dividend-calendar',
  'portfolio creator': '/portfolio-creator',
  milestones: '/milestones',
  strategies: '/strategies',
  instruments: '/instruments',
  'data sources': '/data-sources',
  maintenance: '/maintenance',
  roles: '/roles',
  brokers: '/brokers',
  sectors: '/sectors',
  reasons: '/reasons',
  positions: '/positions',
  cash: '/cash',
  playbooks: '/playbooks',
  research: '/research',
  backtesting: '/backtesting',
  braindump: '/braindump',
  ideas: '/ideas',
};

const FEATURE_TAB_MAP: Record<string, Record<string, string>> = {
  maintenance: {
    'data source usage': 'usage',
    'error log history': 'logs',
    backups: 'backups',
    'feature requests': 'requests',
    'backend network': 'network',
  },
  alerts: {
    'price targets': 'targets',
    configuration: 'config',
    journal: 'journal',
  },
  positions: {
    'current positions': 'current',
    'record transaction + journal': 'journal',
    'realized pnl': 'realized',
  },
  'advanced charting': {
    'candlestick chart': 'candles',
    'intrinsic p&l': 'intrinsic',
    'position correlation': 'correlation',
    'benchmark correlation': 'benchmark-correlation',
    seasonality: 'seasonality',
    'social interest': 'social-interest',
  },
};

const MAINTENANCE_SUBTAB_MAP: Record<string, Set<string>> = {
  requests: new Set(['active', 'staged', 'completed']),
  usage: new Set(['daily', 'cumulative']),
};

export const resolveFeatureRoute = (feature?: string | null): string | null => {
  if (!feature) return null;
  const parts = feature
    .split('/')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const appName = parts[0];
  if (!appName) return null;
  const baseRoute = FEATURE_ROUTE_MAP[appName];
  if (!baseRoute) return null;

  const tab = parts[1] ? FEATURE_TAB_MAP[appName]?.[parts[1]] : undefined;
  if (!tab) return baseRoute;

  const params = new URLSearchParams();
  params.set('tab', tab);
  const subTab = parts[2];
  if (appName === 'maintenance' && subTab && MAINTENANCE_SUBTAB_MAP[tab]?.has(subTab)) {
    params.set('subTab', subTab);
  }
  return `${baseRoute}?${params.toString()}`;
};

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
  const [activePage, setActivePage] = useState(0);
  const [stagedPage, setStagedPage] = useState(0);
  const [completedPage, setCompletedPage] = useState(0);
  // Per-column fuzzy filters: click a column's 🔍 to open its input — it matches
  // ONLY that column, server-side across ALL rows, so results span every page.
  // Click a status badge (or the 🏷 in the Status header) to filter by that status.
  const [activeFeature, setActiveFeature] = useState('');
  const [activeDesc, setActiveDesc] = useState('');
  const [activeStatus, setActiveStatus] = useState('');
  const [openActive, setOpenActive] = useState<FilterColumn | null>(null);
  const [stagedFeature, setStagedFeature] = useState('');
  const [stagedDesc, setStagedDesc] = useState('');
  const [stagedFeedback, setStagedFeedback] = useState('');
  const [openStaged, setOpenStaged] = useState<FilterColumn | null>(null);
  const [completedFeature, setCompletedFeature] = useState('');
  const [completedDesc, setCompletedDesc] = useState('');
  const [completedFeedback, setCompletedFeedback] = useState('');
  const [completedStatus, setCompletedStatus] = useState('');
  const [openCompleted, setOpenCompleted] = useState<FilterColumn | null>(null);
  const [globalStatuses, setGlobalStatuses] = useState<string[]>([]);
  const activeFeatureQ = useDebouncedValue(activeFeature);
  const activeDescQ = useDebouncedValue(activeDesc);
  const stagedFeatureQ = useDebouncedValue(stagedFeature);
  const stagedDescQ = useDebouncedValue(stagedDesc);
  const stagedFeedbackQ = useDebouncedValue(stagedFeedback);
  const completedFeatureQ = useDebouncedValue(completedFeature);
  const completedDescQ = useDebouncedValue(completedDesc);
  const completedFeedbackQ = useDebouncedValue(completedFeedback);
  const [loading, setLoading] = useState(true);
  const urlSubTab =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('subTab') : null;
  const initialSubTab =
    urlSubTab === 'active' || urlSubTab === 'staged' || urlSubTab === 'completed' ? urlSubTab : null;
  const [subTab, setSubTab] = useState<'active' | 'staged' | 'completed' | null>(initialSubTab);
  const subTabRestoredRef = useRef(initialSubTab !== null);
  const subTabTouchedRef = useRef(false);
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
  const [reopenComment, setReopenComment] = useState('');
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopenNoPenalty, setReopenNoPenalty] = useState(false);
  const [reopenCommitPush, setReopenCommitPush] = useState(true);

  const [dragId, setDragId] = useState<number | null>(null);
  /** Insertion point previewed while dragging: the edge of the row the drop would land at. */
  const [dropTarget, setDropTarget] = useState<{ id: number; edge: 'before' | 'after' } | null>(null);
  const [live, setLive] = useState(false);
  const [copiedUuid, setCopiedUuid] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadRef = useRef<(() => Promise<void>) | null>(null);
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
        return `ws://${window.location.host}/ws-requests`;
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

  // Whenever an applied filter changes, jump back to the first page of matches.
  useEffect(() => {
    setActivePage(0);
  }, [activeFeatureQ, activeDescQ, activeStatus]);

  useEffect(() => {
    setStagedPage(0);
  }, [stagedFeatureQ, stagedDescQ, stagedFeedbackQ]);

  useEffect(() => {
    setCompletedPage(0);
  }, [completedFeatureQ, completedDescQ, completedFeedbackQ, completedStatus]);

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
  const activeFiltering = activeFeatureQ !== '' || activeDescQ !== '' || activeStatus !== '';
  const stagedFiltering =
    stagedFeatureQ !== '' || stagedDescQ !== '' || stagedFeedbackQ !== '';
  const completedFiltering =
    completedFeatureQ !== '' || completedDescQ !== '' || completedFeedbackQ !== '' || completedStatus !== '';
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
  const clearActive = () => {
    setActiveFeature('');
    setActiveDesc('');
    setActiveStatus('');
    setOpenActive(null);
    setActivePage(0);
  };
  const clearStaged = () => {
    setStagedFeature('');
    setStagedDesc('');
    setStagedFeedback('');
    setOpenStaged(null);
    setStagedPage(0);
  };
  const clearCompleted = () => {
    setCompletedFeature('');
    setCompletedDesc('');
    setCompletedFeedback('');
    setCompletedStatus('');
    setOpenCompleted(null);
    setCompletedPage(0);
  };
  const toggleOpen = (
    which: FilterColumn,
    open: FilterColumn | null,
    setOpen: (v: FilterColumn | null) => void,
  ) => setOpen(open === which ? null : which);

  const load = useCallback(async () => {
    try {
      const [a, s, c, settings] = await Promise.all([
        fetchActiveRequests(activePage, PAGE_SIZE, {
          feature: activeFeatureQ || undefined,
          description: activeDescQ || undefined,
          status: activeStatus || undefined,
          project: project || undefined,
        }),
        fetchStagedRequests(stagedPage, PAGE_SIZE, {
          feature: stagedFeatureQ || undefined,
          description: stagedDescQ || undefined,
          feedback: stagedFeedbackQ || undefined,
          project: project || undefined,
        }),
        fetchCompletedRequests(completedPage, PAGE_SIZE, {
          feature: completedFeatureQ || undefined,
          description: completedDescQ || undefined,
          feedback: completedFeedbackQ || undefined,
          status: completedStatus || undefined,
          project: project || undefined,
        }),
        Promise.resolve(fetchRequestSettings?.()).catch(() => undefined),
      ]);
      setActive(a);
      setStaged(s);
      setCompleted(c);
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
      if (!subTabRestoredRef.current && !subTabTouchedRef.current) {
        subTabRestoredRef.current = true;
        if (
          settings &&
          (settings.lastSubTab === 'active' || settings.lastSubTab === 'staged' || settings.lastSubTab === 'completed')
        ) {
          setSubTab(settings.lastSubTab);
        } else {
          setSubTab('active');
        }
      }
      Promise.resolve(fetchRequestAccuracy?.(project)).then((acc) => {
        if (acc && typeof acc.accuracyPct === 'number') {
          setAccuracy(acc);
        }
      }).catch(() => {});
    } catch {
      setError('Failed to load feature requests.');
      setSubTab((prev) => prev ?? 'active');
    } finally {
      setLoading(false);
    }
  }, [activePage, stagedPage, completedPage, activeFeatureQ, activeDescQ, activeStatus,
    stagedFeatureQ, stagedDescQ, stagedFeedbackQ,
    completedFeatureQ, completedDescQ, completedFeedbackQ, completedStatus]);

  useEffect(() => {
    loadRef.current = load;
    load();
  }, [load]);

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
    if (page === activePage) return;
    pendingScrollRef.current = 'active';
    setActivePage(page);
  };

  const handleStagedPageChange = (page: number) => {
    if (page === stagedPage) return;
    pendingScrollRef.current = 'staged';
    setStagedPage(page);
  };

  const handleCompletedPageChange = (page: number) => {
    if (page === completedPage) return;
    pendingScrollRef.current = 'completed';
    setCompletedPage(page);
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
        );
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

  const reopenInFlight = useRef(false);
  const reopenTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Reopen must never silently lose the typed comment: the modal only closes once the backend
  // confirmed the reopen, failures are shown inside the modal, and the comment is kept for a retry.
  const confirmReopen = async () => {
    if (!reopenTarget || reopenInFlight.current) {
      return;
    }
    const commentText = reopenTextareaRef.current ? reopenTextareaRef.current.value : reopenComment;
    reopenInFlight.current = true;
    setBusyId(reopenTarget.id);
    setReopenError(null);
    try {
      await reopenFeatureRequest(
        reopenTarget.id,
        withCommitPushPostfix(commentText, reopenCommitPush),
        reopenNoPenalty,
      );
    } catch (e: any) {
      setReopenError(e?.response?.data?.message || 'Reopen failed - your comment is kept, please retry.');
      setBusyId(null);
      reopenInFlight.current = false;
      return;
    }
    setReopenTarget(null);
    setReopenComment('');
    setReopenNoPenalty(false);
    setReopenCommitPush(true);
    setActivePage(0);
    try {
      await load();
    } catch {
      setError('Reopened, but refreshing the list failed.');
    } finally {
      setBusyId(null);
      reopenInFlight.current = false;
    }
  };

  const confirmReopenRef = useRef(confirmReopen);
  confirmReopenRef.current = confirmReopen;

  // Document-level hotkey so Cmd/Ctrl+Enter works wherever focus is while the modal is open.
  useEffect(() => {
    if (reopenTarget === null) {
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Never discard typed text via an accidental Escape; only an empty comment aborts.
        const currentText = reopenTextareaRef.current ? reopenTextareaRef.current.value : reopenComment;
        if (!currentText.trim() && !reopenInFlight.current) {
          e.preventDefault();
          setReopenTarget(null);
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
  }, [reopenTarget, reopenComment]);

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
    if (dragId === null || dragId === targetId) {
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
    if (dragId === null) return;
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
    const route = resolveFeatureRoute(feature);
    if (!route) return feature;
    const key = (reqProject || project || 'default').trim();
    const base =
      projectUrls?.[key]?.replace(/\/+$/, '') ||
      (key !== 'default' &&
      key !== 'feature-requests' &&
      typeof window !== 'undefined' &&
      window.location.hostname.endsWith('.localhost')
        ? `${window.location.protocol}//${key}.localhost`
        : '');
    const href = base ? `${base}${route}` : route;
    return (
      <span className="d-inline-flex align-items-center gap-1">
        <span>{feature}</span>
        <a
          href={href}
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
    Boolean(r.everCompleted) ||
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

  if (loading || subTab === null) {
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
                const color = accuracy.accuracyPct >= 90 ? '#198754' : accuracy.accuracyPct >= 75 ? '#d97706' : '#dc3545';
                return (
                  <div
                    className="d-flex align-items-center border rounded px-1 bg-light flex-grow-1"
                    style={{ height: 24, minWidth: 84 }}
                    title="Reward Level trend over completed requests"
                  >
                    <ResponsiveContainer width="100%" height={20}>
                      <LineChart data={pts}>
                        <YAxis hide domain={[Math.max(0, min - pad), Math.min(100, max + pad)]} />
                        <Line
                          type="monotone"
                          dataKey="value"
                          stroke={color}
                          strokeWidth={1.75}
                          dot={false}
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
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
          if (k !== 'active' && k !== 'staged' && k !== 'completed') return;
          subTabTouchedRef.current = true;
          subTabRestoredRef.current = true;
          setSubTab(k);
          Promise.resolve(updateRequestSettings?.({ lastSubTab: k })).catch(() => {});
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
        {activeFiltering && <small className="text-muted fw-normal">({active.totalElements} match{active.totalElements === 1 ? '' : 'es'})</small>}
      </h6>
      <Table hover responsive size="sm">
        <thead>
          <tr>
            <th style={{ width: '30px' }} aria-label="Reorder" />
            <th style={{ width: '50px' }}>#</th>
            <th style={{ width: '115px' }}>ID</th>
            <th style={{ width: '130px' }}>Project</th>
            <th style={{ width: '25%' }}>
              Feature{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search feature column"
                onClick={() => toggleOpen('feature', openActive, setOpenActive)}
              >
                🔍
              </Button>
            </th>
            <th>
              Description{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search description column"
                onClick={() => toggleOpen('description', openActive, setOpenActive)}
              >
                🔍
              </Button>
            </th>
            <th style={{ width: '130px' }}>
              Status{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Filter by status (or click a status badge)"
                aria-label="Filter active by status"
                onClick={() => toggleOpen('status', openActive, setOpenActive)}
              >
                🏷
              </Button>
            </th>
            <th style={{ width: '105px' }}>Parallelizable</th>
            <th style={{ width: '135px' }}>Created</th>
            <th className="text-end" style={{ width: '280px' }}>Actions</th>
          </tr>
          {(openActive !== null || activeFiltering) && (
            <tr>
              <th /><th /><th /><th />
              <th>
                {(openActive === 'feature' || activeFeature !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter active by feature"
                    value={activeFeature}
                    onChange={(e) => setActiveFeature(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openActive === 'description' || activeDesc !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter active by description"
                    value={activeDesc}
                    onChange={(e) => setActiveDesc(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openActive === 'status' || activeStatus !== '') && (
                  <Form.Select
                    size="sm"
                    aria-label="Active status value"
                    value={activeStatus}
                    onChange={(e) => { setActiveStatus(e.target.value); setActivePage(0); }}
                  >
                    <option value="">All statuses</option>
                    {activeStatusOptions.map((s) => (
                      <option key={s} value={s}>{s.replace('_', ' ')}</option>
                    ))}
                  </Form.Select>
                )}
              </th>
              <th /><th />
              <th className="text-end">
                {activeFiltering && (
                  <Button variant="link" size="sm" className="p-0" onClick={clearActive}>
                    Clear
                  </Button>
                )}
              </th>
            </tr>
          )}
        </thead>
        <tbody
          onDragOver={(e) => {
            e.preventDefault();
          }}
          onDragLeave={(e) => {
            const related = e.relatedTarget as Node | null;
            if (!related || !e.currentTarget.contains(related)) {
              setDropTarget(null);
            }
          }}
          onDrop={(e) => {
            // Reached only from the table's empty space (row drops stop propagation): land at the end.
            e.preventDefault();
            setDropTarget(null);
            dropAtEnd();
          }}
        >
          {active.content.map((r, idx) => {
            // Page-local idx is not enough: on a full first page the last row is not
            // globally last (and vice versa), so edge-disabling uses the global position.
            const globalIndex = active.number * active.size + idx;
            const isFirst = globalIndex === 0;
            const isLast = globalIndex === active.totalElements - 1;
            const dropEdge = dropEdgeOfRow(r.id);
            const rowClasses = [r.onHold ? 'table-warning' : '', dropEdge ? `drop-edge-${dropEdge}` : '']
              .filter(Boolean)
              .join(' ');
            return (
            <tr
              key={r.id}
              className={rowClasses}
              data-drop-edge={dropEdge}
              style={edgeStyle(r.id)}
              onDragEnter={(e) => {
                e.preventDefault();
                if (dragId !== null) {
                  if (dragId === r.id) {
                    setDropTarget(null);
                  } else {
                    setDropTarget({ id: r.id, edge: edgeOf(e, e.currentTarget) });
                  }
                }
              }}
              onDragOver={(e) => {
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
              }}
              onDragLeave={(e) => {
                const related = e.relatedTarget as Node | null;
                if (!related || !e.currentTarget.contains(related)) {
                  setDropTarget((prev) => (prev?.id === r.id ? null : prev));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const edge = edgeOf(e, e.currentTarget);
                setDropTarget(null);
                dropAt(r.id, edge);
              }}
            >
              <td
                className="align-middle text-muted text-center"
                title="Drag to reorder"
                draggable={busyId === null}
                onDragStart={(e) => {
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
                style={{ cursor: 'grab' }}
              >
                ⋮⋮
              </td>
              <td className="align-middle fw-bold">{r.priority ?? '—'}</td>
              <td className="align-middle">{renderUuid(r.uuid)}</td>
              <td className="align-middle"><Badge bg="secondary" className="fw-normal">{r.project || 'default'}</Badge></td>
              <td className="align-middle fw-semibold">{renderFeature(r.feature, r.project)}</td>
              <td className="align-middle">{renderDescription(r)}</td>
              <td className="align-middle">
                {renderStatus(r, (s) => { setActiveStatus(s); setActivePage(0); })}{' '}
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
              </td>
              <td className="align-middle">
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
              </td>
              <td className="align-middle small text-muted">{formatDate(r.createdAt)}</td>
              <td className="text-end align-middle">
                <Button
                  variant="outline-secondary"
                  size="sm"
                  className="me-1 mb-1"
                  disabled={busyId !== null || isFirst}
                  title="Move to top (highest priority)"
                  onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'top'))}
                >
                  ⏫
                </Button>
                <Button
                  variant="outline-secondary"
                  size="sm"
                  className="me-1 mb-1"
                  disabled={busyId !== null || isFirst}
                  title="Move up"
                  onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'up'))}
                >
                  ↑
                </Button>
                <Button
                  variant="outline-secondary"
                  size="sm"
                  className="me-1 mb-1"
                  disabled={busyId !== null || isLast}
                  title="Move down"
                  onClick={() => runAction(r.id, () => moveFeatureRequest(r.id, 'down'))}
                >
                  ↓
                </Button>
                <Button
                  variant="outline-secondary"
                  size="sm"
                  className="me-1 mb-1"
                  disabled={busyId !== null || isLast}
                  title="Move to bottom (lowest priority)"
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
              </td>
            </tr>
            );
          })}
          {active.content.length === 0 && (
            <tr>
              <td colSpan={10} className="text-center py-4 text-muted">
                Nothing active — use Add, or long-press anywhere in the app to file one with its location prefilled.
              </td>
            </tr>
          )}
        </tbody>
      </Table>
      <CustomPagination currentPage={active.number} totalPages={active.totalPages} onPageChange={handleActivePageChange} />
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
          {stagedFiltering && <small className="text-muted fw-normal">({staged.totalElements} match{staged.totalElements === 1 ? '' : 'es'})</small>}
        </h6>
      </div>
      <Table hover responsive size="sm">
        <thead>
          <tr>
            <th style={{ width: '115px' }}>ID</th>
            <th style={{ width: '130px' }}>Project</th>
            <th style={{ width: '22%' }}>
              Feature{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search staged feature column"
                onClick={() => toggleOpen('feature', openStaged, setOpenStaged)}
              >
                🔍
              </Button>
            </th>
            <th>
              Description{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search staged description column"
                onClick={() => toggleOpen('description', openStaged, setOpenStaged)}
              >
                🔍
              </Button>
            </th>
            <th style={{ width: '22%' }}>
              Feedback{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search staged feedback column"
                onClick={() => toggleOpen('feedback', openStaged, setOpenStaged)}
              >
                🔍
              </Button>
            </th>
            <th style={{ width: '130px' }}>Status</th>
            <th style={{ width: '135px' }}>Created</th>
            <th style={{ width: '135px' }}>Completed</th>
            <th className="text-end" style={{ width: '280px' }}>Actions</th>
          </tr>
          {(openStaged !== null || stagedFiltering) && (
            <tr>
              <th />
              <th />
              <th>
                {(openStaged === 'feature' || stagedFeature !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter staged by feature"
                    value={stagedFeature}
                    onChange={(e) => setStagedFeature(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openStaged === 'description' || stagedDesc !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter staged by description"
                    value={stagedDesc}
                    onChange={(e) => setStagedDesc(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openStaged === 'feedback' || stagedFeedback !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter staged by feedback"
                    value={stagedFeedback}
                    onChange={(e) => setStagedFeedback(e.target.value)}
                  />
                )}
              </th>
              <th /><th /><th /><th />
              <th className="text-end">
                {stagedFiltering && (
                  <Button variant="link" size="sm" className="p-0" onClick={clearStaged}>
                    Clear
                  </Button>
                )}
              </th>
            </tr>
          )}
        </thead>
        <tbody>
          {staged.content.map((r) => (
            <tr key={r.id}>
              <td className="align-middle">{renderUuid(r.uuid)}</td>
              <td className="align-middle"><Badge bg="secondary" className="fw-normal">{r.project || 'default'}</Badge></td>
              <td className="align-middle fw-semibold">{renderFeature(r.feature, r.project)}</td>
              <td className="align-middle">{renderDescription(r)}</td>
              <td className="align-middle">{renderFeedback(r)}</td>
              <td className="align-middle">{renderStatus(r, () => {})}</td>
              <td className="align-middle small text-muted">{formatDate(r.createdAt)}</td>
              <td className="align-middle small text-muted">{formatDate(r.completedAt || r.updatedAt)}</td>
              <td className="text-end align-middle">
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
                    onClick={() => {
                      setReopenError(null);
                      setReopenTarget(r);
                      setReopenComment('');
                    }}
                  >
                    Reopen
                  </Button>
                )}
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
              </td>
            </tr>
          ))}
          {staged.content.length === 0 && (
            <tr>
              <td colSpan={9} className="text-center py-4 text-muted">
                Nothing staged for verification.
              </td>
            </tr>
          )}
        </tbody>
      </Table>
      <CustomPagination
        currentPage={staged.number}
        totalPages={staged.totalPages}
        onPageChange={handleStagedPageChange}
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
        {completedFiltering && <small className="text-muted fw-normal">({completed.totalElements} match{completed.totalElements === 1 ? '' : 'es'})</small>}
      </h6>
      {dailyCompleted.length > 0 && (
        <div
          aria-label="Day by day completed count"
          data-daily-points={dailyCompleted.map((d) => `${d.date}:${d.count}`).join(',')}
          className="mb-3 p-2 bg-light border rounded"
          style={{ width: '100%', height: 150 }}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dailyCompleted} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} width={32} tick={{ fontSize: 11 }} />
              <Tooltip cursor={{ fill: 'transparent' }} />
              <Bar dataKey="count" name="Completed" fill="#198754" barSize={28} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <Table hover responsive size="sm">
        <thead>
          <tr>
            <th style={{ width: '115px' }}>ID</th>
            <th style={{ width: '130px' }}>Project</th>
            <th style={{ width: '22%' }}>
              Feature{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search completed feature column"
                onClick={() => toggleOpen('feature', openCompleted, setOpenCompleted)}
              >
                🔍
              </Button>
            </th>
            <th>
              Description{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search completed description column"
                onClick={() => toggleOpen('description', openCompleted, setOpenCompleted)}
              >
                🔍
              </Button>
            </th>
            <th style={{ width: '22%' }}>
              Feedback{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Search this column (fuzzy, all pages)"
                aria-label="Search completed feedback column"
                onClick={() => toggleOpen('feedback', openCompleted, setOpenCompleted)}
              >
                🔍
              </Button>
            </th>
            <th style={{ width: '130px' }}>
              Status{' '}
              <Button
                variant="link"
                size="sm"
                className="p-0 text-decoration-none"
                title="Filter by status (or click a status badge)"
                aria-label="Filter completed by status"
                onClick={() => toggleOpen('status', openCompleted, setOpenCompleted)}
              >
                🏷
              </Button>
            </th>
            <th style={{ width: '135px' }}>Created</th>
            <th style={{ width: '135px' }}>Completed</th>
            <th className="text-end" style={{ width: '220px' }}>Actions</th>
          </tr>
          {(openCompleted !== null || completedFiltering) && (
            <tr>
              <th />
              <th />
              <th>
                {(openCompleted === 'feature' || completedFeature !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter completed by feature"
                    value={completedFeature}
                    onChange={(e) => setCompletedFeature(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openCompleted === 'description' || completedDesc !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter completed by description"
                    value={completedDesc}
                    onChange={(e) => setCompletedDesc(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openCompleted === 'feedback' || completedFeedback !== '') && (
                  <Form.Control
                    size="sm"
                    placeholder="Fuzzy search…"
                    aria-label="Filter completed by feedback"
                    value={completedFeedback}
                    onChange={(e) => setCompletedFeedback(e.target.value)}
                  />
                )}
              </th>
              <th>
                {(openCompleted === 'status' || completedStatus !== '') && (
                  <Form.Select
                    size="sm"
                    aria-label="Completed status value"
                    value={completedStatus}
                    onChange={(e) => { setCompletedStatus(e.target.value); setCompletedPage(0); }}
                  >
                    <option value="">All statuses</option>
                    {completedStatusOptions.map((s) => (
                      <option key={s} value={s}>{s.replace('_', ' ')}</option>
                    ))}
                  </Form.Select>
                )}
              </th>
              <th /><th />
              <th className="text-end">
                {completedFiltering && (
                  <Button variant="link" size="sm" className="p-0" onClick={clearCompleted}>
                    Clear
                  </Button>
                )}
              </th>
            </tr>
          )}
        </thead>
        <tbody>
          {completed.content.map((r) => (
            <tr key={r.id}>
              <td className="align-middle">{renderUuid(r.uuid)}</td>
              <td className="align-middle"><Badge bg="secondary" className="fw-normal">{r.project || 'default'}</Badge></td>
              <td className="align-middle fw-semibold">{renderFeature(r.feature, r.project)}</td>
              <td className="align-middle">{renderDescription(r)}</td>
              <td className="align-middle">{renderFeedback(r)}</td>
              <td className="align-middle">{renderStatus(r, (s) => { setCompletedStatus(s); setCompletedPage(0); })}</td>
              <td className="align-middle small text-muted">{formatDate(r.createdAt)}</td>
              <td className="align-middle small text-muted">{formatDate(r.completedAt || r.updatedAt)}</td>
              <td className="text-end align-middle">
                {canReopen(r) && (
                  <Button
                    variant="outline-info"
                    size="sm"
                    className="me-1 mb-1"
                    disabled={busyId !== null}
                    title="Send back for rework (moves to top of Active)"
                    onClick={() => {
                      setReopenError(null);
                      setReopenTarget(r);
                      setReopenComment('');
                    }}
                  >
                    Reopen
                  </Button>
                )}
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
              </td>
            </tr>
          ))}
          {completed.content.length === 0 && (
            <tr>
              <td colSpan={9} className="text-center py-4 text-muted">
                Nothing completed yet.
              </td>
            </tr>
          )}
        </tbody>
      </Table>
      <CustomPagination
        currentPage={completed.number}
        totalPages={completed.totalPages}
        onPageChange={handleCompletedPageChange}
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

      {/* Reopen with a comment explaining what to fix (appended to the description) */}
      <Modal
        show={reopenTarget !== null}
        onHide={() => {
          if (!reopenInFlight.current) setReopenTarget(null);
        }}
        backdrop="static"
        keyboard={false}
        centered
        data-escape-guard={reopenComment.trim().length > 0 ? 'true' : undefined}
      >
        <Modal.Header closeButton>
          <Modal.Title>Reopen “{reopenTarget?.feature}”</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {reopenError && <Alert variant="danger">{reopenError}</Alert>}
          <Form.Group>
            <Form.Label>Why is it being reopened? (optional)</Form.Label>
            <Form.Control
              ref={reopenTextareaRef}
              as="textarea"
              rows={4}
              value={reopenComment}
              onChange={(e) => setReopenComment(e.target.value)}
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
            checked={reopenNoPenalty}
            onChange={(e) => setReopenNoPenalty(e.target.checked)}
          />
          <Form.Check
            id="reopen-commit-push-check"
            type="checkbox"
            className="mt-2"
            label="Commit and push upon completion"
            checked={reopenCommitPush}
            onChange={(e) => setReopenCommitPush(e.target.checked)}
          />
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="secondary"
            disabled={busyId !== null}
            onClick={() => {
              if (!reopenInFlight.current) setReopenTarget(null);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="info"
            data-modal-confirm="true"
            disabled={busyId !== null}
            onClick={() => confirmReopen()}
          >
            {busyId !== null ? 'Reopening…' : 'Reopen'}
          </Button>
        </Modal.Footer>
      </Modal>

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
