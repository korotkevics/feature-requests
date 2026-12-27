import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Client } from '@stomp/stompjs';
import FeatureRequestsTab from './FeatureRequestsTab';

vi.mock('@stomp/stompjs', () => ({
  Client: vi.fn().mockImplementation(() => ({
    activate: vi.fn(),
    deactivate: vi.fn(),
    subscribe: vi.fn(),
  })),
}));

const jsonResponse = (data: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (data === undefined ? '' : JSON.stringify(data)),
    json: async () => data,
  }) as Response;

describe('FeatureRequestsTab', () => {
  const fetchMock = vi.fn();
  const storageMap = new Map<string, string>();
  const storageMock = {
    getItem: (k: string) => storageMap.get(k) ?? null,
    setItem: (k: string, v: string) => { storageMap.set(k, String(v)); },
    removeItem: (k: string) => { storageMap.delete(k); },
    clear: () => { storageMap.clear(); },
  };

  beforeEach(() => {
    storageMap.clear();
    Object.defineProperty(window, 'localStorage', { configurable: true, value: storageMock });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(Client).mockImplementation(() => ({
      activate: vi.fn(),
      deactivate: vi.fn(),
      subscribe: vi.fn(),
    }) as any);

    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      const pathname = url.split('?')[0];
      if (pathname.endsWith('/active')) {
        return jsonResponse({
          content: [
            {
              id: 1,
              project: 'alpha',
              feature: 'Dashboard / Chart',
              description: 'Add zoom',
              status: 'OPEN',
              onHold: false,
              priority: 1,
              createdAt: '2026-12-12T10:00:00',
              updatedAt: '2026-12-12T10:00:00',
            },
          ],
          totalPages: 1,
          totalElements: 1,
          number: 0,
          size: 10,
        });
      }
      if (pathname.endsWith('/staged') || pathname.endsWith('/completed')) {
        return jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 });
      }
      if (pathname.endsWith('/settings')) {
        return jsonResponse({ allowedParallelization: 1, timeoutMinutes: 180, reopenToBottom: false });
      }
      if (pathname.endsWith('/accuracy')) {
        return jsonResponse({ totalCompleted: 5, totalReopens: 0, accuracyPct: 100, history: [] });
      }
      if (pathname.endsWith('/statuses')) {
        return jsonResponse(['OPEN', 'COMPLETED', 'HUMAN_VERIFIED']);
      }
      return jsonResponse([]);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders Active, Staged, and Completed tabs and passes project filter', async () => {
    render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByText('Dashboard / Chart')).toBeInTheDocument();
    });

    expect(screen.getAllByRole('columnheader', { name: 'Project' }).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('alpha')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Active/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Staged/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Completed/ })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/active?page=0&size=10&project=alpha',
      expect.any(Object),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/requests/accuracy?project=alpha',
      expect.any(Object),
    );
  });

  it('disables drag-and-drop and move controls when viewing all projects (!project)', async () => {
    render(<FeatureRequestsTab apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByText('Dashboard / Chart')).toBeInTheDocument();
    });

    const dragHandle = screen.getByText('⋮⋮');
    expect(dragHandle).toHaveAttribute('draggable', 'false');
    expect(screen.getByText('⏫')).toBeDisabled();
    expect(screen.getByText('↑')).toBeDisabled();
    expect(screen.getByText('↓')).toBeDisabled();
    expect(screen.getByText('⏬')).toBeDisabled();
  });

  it('clamps stagedPage when page > 0 becomes empty after Verify', async () => {
    let stagedItems = [{ id: 11, project: 'alpha', feature: 'Staged / Last', status: 'COMPLETED', onHold: false, createdAt: '2026-12-12T10:00:00', updatedAt: '2026-12-12T10:00:00' }];
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const pathname = url.split('?')[0];
      if (init?.method === 'POST' && pathname.endsWith('/advance')) {
        return jsonResponse({ id: 11, status: 'HUMAN_VERIFIED' });
      }
      if (pathname.endsWith('/active')) {
        return jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 });
      }
      if (pathname.endsWith('/staged')) {
        const page = Number(new URLSearchParams(url.split('?')[1] || '').get('page') ?? 0);
        if (page === 0) {
          return jsonResponse({
            content: [{ id: 10, project: 'alpha', feature: 'Staged / Page1', status: 'COMPLETED', onHold: false, createdAt: '2026-12-12T10:00:00', updatedAt: '2026-12-12T10:00:00' }],
            totalPages: stagedItems.length > 0 ? 2 : 1,
            totalElements: stagedItems.length > 0 ? 11 : 10,
            number: 0,
            size: 10,
          });
        }
        return jsonResponse({
          content: stagedItems,
          totalPages: stagedItems.length > 0 ? 2 : 1,
          totalElements: stagedItems.length > 0 ? 11 : 10,
          number: page,
          size: 10,
        });
      }
      if (pathname.endsWith('/completed')) {
        return jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 });
      }
      if (pathname.endsWith('/settings')) {
        return jsonResponse({ allowedParallelization: 1, timeoutMinutes: 180, reopenToBottom: false });
      }
      if (pathname.endsWith('/accuracy')) {
        return jsonResponse({ totalCompleted: 5, totalReopens: 0, accuracyPct: 100, history: [] });
      }
      if (pathname.endsWith('/statuses')) {
        return jsonResponse(['OPEN', 'COMPLETED', 'HUMAN_VERIFIED']);
      }
      return jsonResponse([]);
    });

    render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Staged/ })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Staged/ }));

    await waitFor(() => {
      expect(screen.getByText('Staged / Page1')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '2' }));
    await waitFor(() => {
      expect(screen.getByText('Staged / Last')).toBeInTheDocument();
    });

    stagedItems = [];
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));

    await waitFor(() => {
      expect(screen.getByText('Staged / Page1')).toBeInTheDocument();
    });
  });

  it('uses wss: when window.location.protocol is https: and only renders external links when projectUrls is configured', async () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, protocol: 'https:', host: 'requests.example.com', search: '' },
    });

    try {
      const { rerender } = render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

      await waitFor(() => {
        expect(screen.getByText('Dashboard / Chart')).toBeInTheDocument();
      });

      expect(Client).toHaveBeenCalledWith(
        expect.objectContaining({
          brokerURL: 'wss://requests.example.com/ws-requests',
        }),
      );
      expect(screen.queryByRole('link', { name: 'Open Dashboard / Chart in new tab' })).not.toBeInTheDocument();

      rerender(
        <FeatureRequestsTab
          project="alpha"
          apiBaseUrl="/api/requests"
          projectUrls={{ alpha: 'https://alpha.example.com/' }}
        />,
      );

      await waitFor(() => {
        const link = screen.getByRole('link', { name: 'Open Dashboard / Chart in new tab' });
        expect(link).toHaveAttribute('href', 'https://alpha.example.com');
      });
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it('sends null comment on empty reopen, resets reopen checkboxes on open, and aligns Staged filter row to 9 columns', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const pathname = url.split('?')[0];
      if (init?.method === 'POST' && pathname.endsWith('/reopen')) {
        return jsonResponse({ id: 20, status: 'REOPENED' });
      }
      if (pathname.endsWith('/active')) {
        return jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 });
      }
      if (pathname.endsWith('/staged')) {
        return jsonResponse({
          content: [
            {
              id: 20,
              project: 'alpha',
              feature: 'Staged / Item',
              description: 'Fix layout',
              status: 'COMPLETED',
              onHold: false,
              everCompleted: true,
              reopenCount: 0,
              createdAt: '2026-12-12T10:00:00',
              updatedAt: '2026-12-12T10:00:00',
            },
          ],
          totalPages: 1,
          totalElements: 1,
          number: 0,
          size: 10,
        });
      }
      if (pathname.endsWith('/completed')) {
        return jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 });
      }
      if (pathname.endsWith('/settings')) {
        return jsonResponse({ allowedParallelization: 1, timeoutMinutes: 180, reopenToBottom: false });
      }
      if (pathname.endsWith('/accuracy')) {
        return jsonResponse({ totalCompleted: 5, totalReopens: 0, accuracyPct: 100, history: [] });
      }
      if (pathname.endsWith('/statuses')) {
        return jsonResponse(['OPEN', 'COMPLETED', 'HUMAN_VERIFIED']);
      }
      return jsonResponse([]);
    });

    render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Staged/ })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: /Staged/ }));

    await waitFor(() => {
      expect(screen.getByText('Staged / Item')).toBeInTheDocument();
    });

    // Staged table header and filter row must both have 9 <th>s.
    fireEvent.click(screen.getByRole('button', { name: 'Search staged feature column' }));
    const stagedTabPanel = screen.getByText('Staged / Item').closest('table')!;
    const headerRows = stagedTabPanel.querySelectorAll('thead tr');
    expect(headerRows).toHaveLength(2);
    expect(headerRows[0].querySelectorAll('th')).toHaveLength(9);
    expect(headerRows[1].querySelectorAll('th')).toHaveLength(9);

    // Never-reopened item with everCompleted: true must NOT show "Don't Count for a penalty" in Edit modal.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.queryByLabelText("Don't Count for a penalty")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    // Open Reopen modal, toggle checkboxes, cancel, reopen again -> checkboxes must be reset.
    fireEvent.click(within(stagedTabPanel).getByRole('button', { name: 'Reopen' }));
    const noPenaltyBox = document.getElementById('reopen-no-penalty') as HTMLInputElement;
    const commitPushBox = document.getElementById('reopen-commit-push-check') as HTMLInputElement;
    expect(noPenaltyBox.checked).toBe(false);
    expect(commitPushBox.checked).toBe(true);
    fireEvent.click(noPenaltyBox);
    fireEvent.click(commitPushBox);
    expect(noPenaltyBox.checked).toBe(true);
    expect(commitPushBox.checked).toBe(false);
    const reopenDialog = noPenaltyBox.closest('.modal') as HTMLElement;
    fireEvent.click(within(reopenDialog).getByRole('button', { name: 'Cancel' }));

    fireEvent.click(within(stagedTabPanel).getByRole('button', { name: 'Reopen' }));
    expect((document.getElementById('reopen-no-penalty') as HTMLInputElement).checked).toBe(false);
    expect((document.getElementById('reopen-commit-push-check') as HTMLInputElement).checked).toBe(true);

    // Submitting with empty comment must send comment: null (NOT COMMIT_PUSH_POSTFIX).
    const confirmBtn = document.querySelector('[data-modal-confirm="true"]') as HTMLButtonElement;
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/requests/20/reopen',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ comment: null }),
        }),
      );
    });
  });

  it('stores lastSubTab in localStorage without calling PUT /settings and restores it on mount', async () => {
    const { unmount } = render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Completed/ })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Completed/ }));
    expect(window.localStorage.getItem('feature-requests:lastSubTab')).toBe('completed');

    const putSettingsCalls = fetchMock.mock.calls.filter(
      ([url, init]) => String(url).endsWith('/settings') && init?.method === 'PUT',
    );
    expect(putSettingsCalls).toHaveLength(0);

    unmount();
    render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /Completed/ })).toHaveAttribute('aria-selected', 'true');
    });
  });

  it('coalesces overlapping load() calls triggered by WebSocket bursts', async () => {
    let wsCallback: (() => void) | undefined;
    let resolveActive!: (value: Response) => void;
    let activeCallCount = 0;

    vi.mocked(Client).mockImplementation((cfg: any) => {
      const client = {
        activate: vi.fn(() => {
          cfg.onConnect?.();
        }),
        deactivate: vi.fn(),
        subscribe: vi.fn((_topic: string, cb: () => void) => {
          wsCallback = cb;
        }),
      };
      return client as any;
    });

    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const pathname = String(input).split('?')[0];
      if (pathname.endsWith('/active')) {
        activeCallCount += 1;
        if (activeCallCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveActive = resolve;
          });
        }
        return Promise.resolve(jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 }));
      }
      if (pathname.endsWith('/staged') || pathname.endsWith('/completed')) {
        return Promise.resolve(jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 }));
      }
      if (pathname.endsWith('/settings')) {
        return Promise.resolve(jsonResponse({ allowedParallelization: 1, timeoutMinutes: 180, reopenToBottom: false }));
      }
      if (pathname.endsWith('/accuracy')) {
        return Promise.resolve(jsonResponse({ totalCompleted: 0, totalReopens: 0, accuracyPct: 100, history: [] }));
      }
      if (pathname.endsWith('/statuses')) {
        return Promise.resolve(jsonResponse(['OPEN']));
      }
      return Promise.resolve(jsonResponse([]));
    });

    render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);
    expect(activeCallCount).toBe(1);

    // Simulate 10 WebSocket echoes arriving while the first load() is still in flight.
    act(() => {
      for (let i = 0; i < 10; i++) {
        wsCallback?.();
      }
    });

    // Still only 1 active GET in flight; the 10 echoes coalesced into a single pending reload.
    expect(activeCallCount).toBe(1);

    await act(async () => {
      resolveActive(jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 }));
    });

    await waitFor(() => {
      expect(activeCallCount).toBe(2);
    });
  });

  it('renders inline SVG sparkline and daily completed bar chart', async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const pathname = String(input).split('?')[0];
      if (pathname.endsWith('/active') || pathname.endsWith('/staged') || pathname.endsWith('/completed')) {
        return jsonResponse({ content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 });
      }
      if (pathname.endsWith('/settings')) {
        return jsonResponse({ allowedParallelization: 1, timeoutMinutes: 180, reopenToBottom: false });
      }
      if (pathname.endsWith('/accuracy')) {
        return jsonResponse({
          totalCompleted: 5,
          totalReopens: 1,
          accuracyPct: 83.3,
          history: [{ id: 1, value: 100 }, { id: 2, value: 83.3 }],
          dailyCompleted: [
            { date: '2026-12-25', count: 2 },
            { date: '2026-12-26', count: 3 },
          ],
        });
      }
      if (pathname.endsWith('/statuses')) {
        return jsonResponse(['OPEN', 'HUMAN_VERIFIED']);
      }
      return jsonResponse([]);
    });

    render(<FeatureRequestsTab project="alpha" apiBaseUrl="/api/requests" />);

    await waitFor(() => {
      expect(screen.getByLabelText('Reward Level sparkline')).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Reward Level sparkline').tagName.toLowerCase()).toBe('svg');

    fireEvent.click(screen.getByRole('tab', { name: /Completed/ }));
    const barChart = screen.getByLabelText('Day by day completed bar chart');
    expect(barChart.tagName.toLowerCase()).toBe('svg');
    expect(barChart.querySelectorAll('rect')).toHaveLength(2);
  });
});
