import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import FeatureRequestsTab from './FeatureRequestsTab';

vi.mock('axios', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('@stomp/stompjs', () => ({
  Client: vi.fn().mockImplementation(() => ({
    activate: vi.fn(),
    deactivate: vi.fn(),
    subscribe: vi.fn(),
  })),
}));

describe('FeatureRequestsTab', () => {
  beforeEach(() => {
    vi.mocked(axios.get).mockImplementation(async (url: string) => {
      if (url.endsWith('/active')) {
        return {
          data: {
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
          },
        };
      }
      if (url.endsWith('/staged') || url.endsWith('/completed')) {
        return { data: { content: [], totalPages: 0, totalElements: 0, number: 0, size: 10 } };
      }
      if (url.endsWith('/settings')) {
        return { data: { allowedParallelization: 1, timeoutMinutes: 180, reopenToBottom: false, lastSubTab: 'active' } };
      }
      if (url.endsWith('/accuracy')) {
        return { data: { totalCompleted: 5, totalReopens: 0, accuracyPct: 100, history: [] } };
      }
      if (url.endsWith('/statuses')) {
        return { data: ['OPEN', 'COMPLETED', 'HUMAN_VERIFIED'] };
      }
      return { data: [] };
    });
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
    expect(axios.get).toHaveBeenCalledWith('/api/requests/active', {
      params: { page: 0, size: 10, project: 'alpha' },
    });
    expect(axios.get).toHaveBeenCalledWith('/api/requests/accuracy', {
      params: { project: 'alpha' },
    });
  });
});
