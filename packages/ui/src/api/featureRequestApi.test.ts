import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  configureFeatureRequests,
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

const mockJsonResponse = (data: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (data === undefined ? '' : JSON.stringify(data)),
    json: async () => data,
  }) as Response;

describe('featureRequestApi', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    configureFeatureRequests({ baseUrl: '/api/requests', project: '' });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('includes DEFAULT_PROJECT in createFeatureRequest and allows an explicit project override', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse({ id: 10 }));
    configureFeatureRequests({ project: 'alpha' });

    await createFeatureRequest('Charts / Zoom', 'Add zoom');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          feature: 'Charts / Zoom',
          description: 'Add zoom',
          project: 'alpha',
        }),
      }),
    );

    await createFeatureRequest('Charts / Zoom', 'Add zoom', true, false, 'beta');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          feature: 'Charts / Zoom',
          description: 'Add zoom',
          parallelizable: true,
          straightToCompleted: false,
          project: 'beta',
        }),
      }),
    );
  });

  it('fetches the paged active and completed tables', async () => {
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({ content: [{ id: 1 }], totalPages: 3, totalElements: 21, number: 0, size: 10 }),
    );
    const page = await fetchActiveRequests(0, 10);
    expect(fetchMock).toHaveBeenCalledWith('/api/requests/active?page=0&size=10', expect.any(Object));
    expect(page.totalPages).toBe(3);

    fetchMock.mockResolvedValueOnce(mockJsonResponse({ content: [], totalPages: 0 }));
    await fetchStagedRequests(1, 10);
    expect(fetchMock).toHaveBeenCalledWith('/api/requests/staged?page=1&size=10', expect.any(Object));

    fetchMock.mockResolvedValueOnce(mockJsonResponse({ content: [], totalPages: 0 }));
    await fetchCompletedRequests(2, 10);
    expect(fetchMock).toHaveBeenCalledWith('/api/requests/completed?page=2&size=10', expect.any(Object));
  });

  it('sends per-column fuzzy filters and status to the server so they span all pages', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse({ content: [] }));
    await fetchActiveRequests(0, 10, { feature: 'chart', status: 'OPEN' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/active?page=0&size=10&feature=chart&status=OPEN',
      expect.any(Object),
    );

    await fetchCompletedRequests(1, 10, { feedback: 'wired toggle' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/completed?page=1&size=10&feedback=wired+toggle',
      expect.any(Object),
    );

    // Blank filters are omitted, not sent as empty strings.
    await fetchActiveRequests(0, 10, { feature: '   ', description: '' });
    expect(fetchMock).toHaveBeenCalledWith('/api/requests/active?page=0&size=10', expect.any(Object));

    fetchMock.mockResolvedValueOnce(mockJsonResponse(['OPEN', 'COMPLETED']));
    expect(await fetchDistinctStatuses()).toEqual(['OPEN', 'COMPLETED']);
    expect(fetchMock).toHaveBeenCalledWith('/api/requests/statuses', expect.any(Object));
  });

  it('persists drag-and-drop order', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse([]));
    await reorderFeatureRequests([3, 1, 2]);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/order',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ ids: [3, 1, 2] }),
      }),
    );
  });

  it('creates, verifies, reopens with a comment, holds and deletes', async () => {
    fetchMock.mockResolvedValue(mockJsonResponse({ id: 7 }));
    await createFeatureRequest('Ideas / Table', 'Add **export**.');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          feature: 'Ideas / Table',
          description: 'Add **export**.',
        }),
      }),
    );

    await verifyFeatureRequest(7);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/7/advance',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ verify: true }),
      }),
    );
    await reopenFeatureRequest(7, 'still flickers');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/7/reopen',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ comment: 'still flickers' }),
      }),
    );
    await setFeatureRequestHold(7, true);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/7/hold',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ onHold: true }),
      }),
    );
    await deleteFeatureRequest(7);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/7',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('maps every status to a badge variant', () => {
    expect(statusBadgeVariant.REOPENED).toBe('warning');
    expect(statusBadgeVariant.TIMED_OUT).toBe('danger');
    expect(Object.keys(statusBadgeVariant)).toEqual(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'HUMAN_VERIFIED', 'REOPENED', 'TIMED_OUT']);
  });
});
