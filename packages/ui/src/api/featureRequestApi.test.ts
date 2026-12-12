import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import {
  fetchFeatureRequests,
  fetchActiveRequests,
  fetchStagedRequests,
  fetchCompletedRequests,
  fetchDistinctStatuses,
  createFeatureRequest,
  reorderFeatureRequests,
  verifyFeatureRequest,
  reopenFeatureRequest,
  setFeatureRequestHold,
  deleteFeatureRequest,
  statusBadgeVariant,
} from './featureRequestApi';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

describe('featureRequestApi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists requests from the base endpoint', async () => {
    const rows = [{ id: 1, feature: 'Overview / P&L Chart', status: 'OPEN', onHold: false }];
    vi.mocked(axios.get).mockResolvedValueOnce({ data: rows });
    expect(await fetchFeatureRequests()).toEqual(rows);
    expect(axios.get).toHaveBeenCalledWith('/api/requests');
  });

  it('fetches the paged active and completed tables', async () => {
    vi.mocked(axios.get).mockResolvedValueOnce({
      data: { content: [{ id: 1 }], totalPages: 3, totalElements: 21, number: 0, size: 10 },
    });
    const page = await fetchActiveRequests(0, 10);
    expect(axios.get).toHaveBeenCalledWith('/api/requests/active', { params: { page: 0, size: 10 } });
    expect(page.totalPages).toBe(3);

    vi.mocked(axios.get).mockResolvedValueOnce({ data: { content: [], totalPages: 0 } });
    await fetchStagedRequests(1, 10);
    expect(axios.get).toHaveBeenCalledWith('/api/requests/staged', { params: { page: 1, size: 10 } });

    vi.mocked(axios.get).mockResolvedValueOnce({ data: { content: [], totalPages: 0 } });
    await fetchCompletedRequests(2, 10);
    expect(axios.get).toHaveBeenCalledWith('/api/requests/completed', { params: { page: 2, size: 10 } });
  });

  it('sends per-column fuzzy filters and status to the server so they span all pages', async () => {
    vi.mocked(axios.get).mockResolvedValue({ data: { content: [] } });
    await fetchActiveRequests(0, 10, { feature: 'chart', status: 'OPEN' });
    expect(axios.get).toHaveBeenCalledWith('/api/requests/active', {
      params: { page: 0, size: 10, feature: 'chart', status: 'OPEN' },
    });

    await fetchCompletedRequests(1, 10, { feedback: 'wired toggle' });
    expect(axios.get).toHaveBeenCalledWith('/api/requests/completed', {
      params: { page: 1, size: 10, feedback: 'wired toggle' },
    });

    // Blank filters are omitted, not sent as empty strings.
    await fetchActiveRequests(0, 10, { feature: '   ', description: '' });
    expect(axios.get).toHaveBeenCalledWith('/api/requests/active', {
      params: { page: 0, size: 10 },
    });

    vi.mocked(axios.get).mockResolvedValueOnce({ data: ['OPEN', 'COMPLETED'] });
    expect(await fetchDistinctStatuses()).toEqual(['OPEN', 'COMPLETED']);
    expect(axios.get).toHaveBeenCalledWith('/api/requests/statuses');
  });

  it('persists drag-and-drop order', async () => {
    vi.mocked(axios.post).mockResolvedValue({ data: [] });
    await reorderFeatureRequests([3, 1, 2]);
    expect(axios.post).toHaveBeenCalledWith('/api/requests/order', { ids: [3, 1, 2] });
  });

  it('creates, reopens with a comment, holds and deletes', async () => {
    vi.mocked(axios.post).mockResolvedValue({ data: { id: 7 } });
    await createFeatureRequest('Ideas / Table', 'Add **export**.');
    expect(axios.post).toHaveBeenCalledWith('/api/requests', {
      feature: 'Ideas / Table',
      description: 'Add **export**.',
    });

    await verifyFeatureRequest(7);
    expect(axios.post).toHaveBeenCalledWith('/api/requests/7/advance', {});
    await reopenFeatureRequest(7, 'still flickers');
    expect(axios.post).toHaveBeenCalledWith('/api/requests/7/reopen', { comment: 'still flickers' });
    await setFeatureRequestHold(7, true);
    expect(axios.post).toHaveBeenCalledWith('/api/requests/7/hold', { onHold: true });
    await deleteFeatureRequest(7);
    expect(axios.delete).toHaveBeenCalledWith('/api/requests/7');
  });

  it('maps every status to a badge variant', () => {
    expect(statusBadgeVariant.REOPENED).toBe('warning');
    expect(statusBadgeVariant.TIMED_OUT).toBe('danger');
    expect(Object.keys(statusBadgeVariant)).toEqual(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'HUMAN_VERIFIED', 'REOPENED', 'TIMED_OUT']);
  });
});
