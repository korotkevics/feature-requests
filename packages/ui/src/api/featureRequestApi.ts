export type FeatureRequestStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'HUMAN_VERIFIED' | 'REOPENED' | 'TIMED_OUT';

export interface FeatureRequest {
  id: number;
  uuid?: string;
  project?: string;
  feature: string;
  description?: string;
  /** Read-only completion report written by the LLM agent when moving to COMPLETED. */
  completionFeedback?: string | null;
  status: FeatureRequestStatus;
  onHold: boolean;
  parallelizable?: boolean;
  straightToCompleted?: boolean;
  everCompleted?: boolean;
  reopenCount?: number;
  lastReopenNoPenalty?: boolean;
  priority?: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | null;
}

export type RequestSubTab = 'active' | 'staged' | 'completed';

export interface RequestSettings {
  allowedParallelization: number;
  timeoutMinutes?: number;
  reopenToBottom?: boolean;
}

export interface DailyCompletedCount {
  date: string;
  count: number;
}

export interface RequestAccuracy {
  totalCompleted: number;
  totalReopens: number;
  accuracyPct: number;
  history?: Array<{ id: number; value: number }>;
  dailyCompleted?: DailyCompletedCount[];
}

export interface Page<T> {
  content: T[];
  totalPages: number;
  totalElements: number;
  number: number;
  size: number;
}

let BASE = '/api/requests';
let DEFAULT_PROJECT: string | undefined = undefined;

export const configureFeatureRequests = (opts: { baseUrl?: string; project?: string }) => {
  if (opts.baseUrl !== undefined) {
    BASE = opts.baseUrl.replace(/\/+$/, '');
  }
  if (opts.project !== undefined) {
    DEFAULT_PROJECT = opts.project?.trim() || undefined;
  }
};

export const getFeatureRequestsBaseUrl = () => BASE;
export const getDefaultProject = () => DEFAULT_PROJECT;

/** Per-column fuzzy filters (each matches only its own column) + exact status filter. */
export interface RequestFilters {
  feature?: string;
  description?: string;
  /** Completed table only: matches completionFeedback. */
  feedback?: string;
  status?: string;
  project?: string;
}

const filterParams = (f?: RequestFilters) => {
  const project = f?.project?.trim() || DEFAULT_PROJECT;
  return {
    ...(f?.feature?.trim() ? { feature: f.feature.trim() } : {}),
    ...(f?.description?.trim() ? { description: f.description.trim() } : {}),
    ...(f?.feedback?.trim() ? { feedback: f.feedback.trim() } : {}),
    ...(f?.status ? { status: f.status } : {}),
    ...(project ? { project } : {}),
  };
};

const buildUrl = (path: string, params?: Record<string, string | number | undefined>): string => {
  if (!params) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
};

/** Minimal native fetch wrapper returning parsed JSON and throwing an Error with response metadata on non-2xx. */
export const apiRequest = async <T>(
  url: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> => {
  const { json, headers, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    headers: {
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });
  if (!res.ok) {
    let data: { message?: string } | undefined;
    try {
      data = await res.json();
    } catch {
      data = undefined;
    }
    const err = new Error(data?.message || `Request failed with status ${res.status}`) as Error & {
      response?: { status: number; data: unknown };
    };
    err.response = { status: res.status, data };
    throw err;
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
};

export const fetchActiveRequests = async (
  page = 0,
  size = 10,
  filters?: RequestFilters,
): Promise<Page<FeatureRequest>> =>
  apiRequest<Page<FeatureRequest>>(buildUrl(BASE + '/active', { page, size, ...filterParams(filters) }));

export const fetchStagedRequests = async (
  page = 0,
  size = 10,
  filters?: RequestFilters,
): Promise<Page<FeatureRequest>> =>
  apiRequest<Page<FeatureRequest>>(buildUrl(BASE + '/staged', { page, size, ...filterParams(filters) }));

export const fetchCompletedRequests = async (
  page = 0,
  size = 10,
  filters?: RequestFilters,
): Promise<Page<FeatureRequest>> =>
  apiRequest<Page<FeatureRequest>>(buildUrl(BASE + '/completed', { page, size, ...filterParams(filters) }));

export const verifyFeatureRequest = async (id: number): Promise<FeatureRequest> =>
  apiRequest<FeatureRequest>(`${BASE}/${id}/advance`, { method: 'POST', json: { verify: true } });

/** Distinct statuses present globally (for the status filter dropdowns). */
export const fetchDistinctStatuses = async (): Promise<string[]> =>
  apiRequest<string[]>(BASE + '/statuses');

export const moveFeatureRequest = async (
  id: number,
  direction: 'up' | 'down' | 'top' | 'bottom',
): Promise<FeatureRequest> =>
  apiRequest<FeatureRequest>(`${BASE}/${id}/move`, { method: 'POST', json: { direction } });

export const reorderFeatureRequests = async (ids: number[]): Promise<FeatureRequest[]> =>
  apiRequest<FeatureRequest[]>(BASE + '/order', { method: 'POST', json: { ids } });

export const createFeatureRequest = async (
  feature: string,
  description?: string,
  parallelizable?: boolean,
  straightToCompleted?: boolean,
  project?: string,
): Promise<FeatureRequest> => {
  const effectiveProject = project?.trim() || DEFAULT_PROJECT;
  return apiRequest<FeatureRequest>(BASE, {
    method: 'POST',
    json: {
      feature,
      description,
      ...(parallelizable !== undefined ? { parallelizable } : {}),
      ...(straightToCompleted !== undefined ? { straightToCompleted } : {}),
      ...(effectiveProject ? { project: effectiveProject } : {}),
    },
  });
};

export const updateFeatureRequest = async (
  id: number,
  patch: {
    feature?: string;
    description?: string;
    parallelizable?: boolean;
    straightToCompleted?: boolean;
    lastReopenNoPenalty?: boolean;
  },
): Promise<FeatureRequest> =>
  apiRequest<FeatureRequest>(`${BASE}/${id}`, { method: 'PATCH', json: patch });

export const fetchRequestSettings = async (): Promise<RequestSettings> =>
  apiRequest<RequestSettings>(`${BASE}/settings`);

export const updateRequestSettings = async (
  settings: number | Partial<RequestSettings>,
): Promise<RequestSettings> => {
  const payload = typeof settings === 'number' ? { allowedParallelization: settings } : settings;
  return apiRequest<RequestSettings>(`${BASE}/settings`, { method: 'PUT', json: payload });
};

export const fetchRequestAccuracy = async (project?: string): Promise<RequestAccuracy> => {
  const effectiveProject = project?.trim() || DEFAULT_PROJECT;
  return apiRequest<RequestAccuracy>(
    buildUrl(`${BASE}/accuracy`, effectiveProject ? { project: effectiveProject } : undefined),
  );
};

export const reopenFeatureRequest = async (
  id: number,
  comment?: string,
  noPenalty = false,
): Promise<FeatureRequest> =>
  apiRequest<FeatureRequest>(`${BASE}/${id}/reopen`, {
    method: 'POST',
    json: {
      comment: comment?.trim() || null,
      ...(noPenalty ? { noPenalty: true } : {}),
    },
  });

export const setFeatureRequestHold = async (id: number, onHold: boolean): Promise<FeatureRequest> =>
  apiRequest<FeatureRequest>(`${BASE}/${id}/hold`, { method: 'POST', json: { onHold } });

export const deleteFeatureRequest = async (id: number): Promise<void> => {
  await apiRequest<void>(`${BASE}/${id}`, { method: 'DELETE' });
};

export const statusBadgeVariant: Record<FeatureRequestStatus, string> = {
  OPEN: 'secondary',
  IN_PROGRESS: 'primary',
  COMPLETED: 'success',
  HUMAN_VERIFIED: 'dark',
  REOPENED: 'warning',
  TIMED_OUT: 'danger',
};
