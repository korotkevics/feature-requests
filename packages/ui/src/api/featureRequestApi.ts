import axios from 'axios';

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
  lastSubTab?: RequestSubTab;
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

export const fetchFeatureRequests = async (): Promise<FeatureRequest[]> => {
  const response = await axios.get<FeatureRequest[]>(BASE);
  return response.data;
};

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

export const fetchActiveRequests = async (
  page = 0,
  size = 10,
  filters?: RequestFilters,
): Promise<Page<FeatureRequest>> => {
  const response = await axios.get<Page<FeatureRequest>>(BASE + '/active', {
    params: { page, size, ...filterParams(filters) },
  });
  return response.data;
};

export const fetchStagedRequests = async (
  page = 0,
  size = 10,
  filters?: RequestFilters,
): Promise<Page<FeatureRequest>> => {
  const response = await axios.get<Page<FeatureRequest>>(BASE + '/staged', {
    params: { page, size, ...filterParams(filters) },
  });
  return response.data;
};

export const fetchCompletedRequests = async (
  page = 0,
  size = 10,
  filters?: RequestFilters,
): Promise<Page<FeatureRequest>> => {
  const response = await axios.get<Page<FeatureRequest>>(BASE + '/completed', {
    params: { page, size, ...filterParams(filters) },
  });
  return response.data;
};

export const verifyFeatureRequest = async (id: number): Promise<FeatureRequest> => {
  const response = await axios.post<FeatureRequest>(`${BASE}/${id}/advance`, {});
  return response.data;
};

/** Distinct statuses present globally (for the status filter dropdowns). */
export const fetchDistinctStatuses = async (): Promise<string[]> => {
  const response = await axios.get<string[]>(BASE + '/statuses');
  return response.data;
};

export const moveFeatureRequest = async (
  id: number,
  direction: 'up' | 'down' | 'top' | 'bottom',
): Promise<FeatureRequest> => {
  const response = await axios.post<FeatureRequest>(`${BASE}/${id}/move`, { direction });
  return response.data;
};

export const reorderFeatureRequests = async (ids: number[]): Promise<FeatureRequest[]> => {
  const response = await axios.post<FeatureRequest[]>(BASE + '/order', { ids });
  return response.data;
};

export const createFeatureRequest = async (
  feature: string,
  description?: string,
  parallelizable?: boolean,
  straightToCompleted?: boolean,
): Promise<FeatureRequest> => {
  const response = await axios.post<FeatureRequest>(BASE, {
    feature,
    description,
    ...(parallelizable !== undefined ? { parallelizable } : {}),
    ...(straightToCompleted !== undefined ? { straightToCompleted } : {}),
  });
  return response.data;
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
): Promise<FeatureRequest> => {
  const response = await axios.patch<FeatureRequest>(`${BASE}/${id}`, patch);
  return response.data;
};

export const fetchRequestSettings = async (): Promise<RequestSettings> => {
  const response = await axios.get<RequestSettings>(`${BASE}/settings`);
  return response.data;
};

export const updateRequestSettings = async (
  settings: number | Partial<RequestSettings>,
): Promise<RequestSettings> => {
  const payload = typeof settings === 'number' ? { allowedParallelization: settings } : settings;
  const response = await axios.put<RequestSettings>(`${BASE}/settings`, payload);
  return response.data;
};

export const fetchRequestAccuracy = async (project?: string): Promise<RequestAccuracy> => {
  const effectiveProject = project?.trim() || DEFAULT_PROJECT;
  const response = await axios.get<RequestAccuracy>(`${BASE}/accuracy`, {
    params: effectiveProject ? { project: effectiveProject } : undefined,
  });
  return response.data;
};

export const reopenFeatureRequest = async (
  id: number,
  comment?: string,
  noPenalty = false,
): Promise<FeatureRequest> => {
  const response = await axios.post<FeatureRequest>(`${BASE}/${id}/reopen`, {
    comment: comment?.trim() || null,
    ...(noPenalty ? { noPenalty: true } : {}),
  });
  return response.data;
};

export const setFeatureRequestHold = async (id: number, onHold: boolean): Promise<FeatureRequest> => {
  const response = await axios.post<FeatureRequest>(`${BASE}/${id}/hold`, { onHold });
  return response.data;
};

export const deleteFeatureRequest = async (id: number): Promise<void> => {
  await axios.delete(`${BASE}/${id}`);
};

export const statusBadgeVariant: Record<FeatureRequestStatus, string> = {
  OPEN: 'secondary',
  IN_PROGRESS: 'primary',
  COMPLETED: 'success',
  HUMAN_VERIFIED: 'dark',
  REOPENED: 'warning',
  TIMED_OUT: 'danger',
};
