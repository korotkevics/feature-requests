import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import SuggestionCapture from './SuggestionCapture';

const fetchMock = vi.fn();

describe('SuggestionCapture', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '{}',
      json: async () => ({}),
    } as Response);
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the prefilled form when the summoned button is clicked', async () => {
    render(
      <div data-app="Overview">
        <div data-feature="P&L Chart">
          <span data-testid="chart-spot">chart</span>
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    // Long-press on the chart area.
    fireEvent.pointerDown(screen.getByTestId('chart-spot'), { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });

    const button = screen.getByTitle('File a new feature request for this spot');
    expect(button).toBeTruthy();

    // The click starts with a pointerdown on the button itself — it must NOT dismiss it.
    fireEvent.pointerDown(button, { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    await act(async () => {
      fireEvent.click(button);
    });

    expect(screen.getByText('💡 New feature request')).toBeTruthy();
    const featureInput = screen.getByPlaceholderText('Overview / P&L Chart') as HTMLInputElement;
    expect(featureInput.value).toBe('Overview / P&L Chart');
  });

  it('prefills the pressed menu entry label, not the current page', async () => {
    render(
      <div>
        <nav>
          <a href="/metrics" data-menu-item="Metrics">
            <span data-testid="menu-spot">Metrics</span>
          </a>
        </nav>
        <div data-app="Overview">
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    // Long-press on the sidebar menu entry for Metrics while on Overview.
    fireEvent.pointerDown(screen.getByTestId('menu-spot'), { clientX: 40, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });

    const button = screen.getByTitle('File a new feature request for this spot');
    fireEvent.pointerDown(button, { clientX: 40, clientY: 200, isPrimary: true, button: 0 });
    await act(async () => {
      fireEvent.click(button);
    });

    expect(screen.getByText('💡 New feature request')).toBeTruthy();
    const featureInput = screen.getByPlaceholderText('Overview / P&L Chart') as HTMLInputElement;
    expect(featureInput.value).toBe('Metrics');
  });

  it('prefills a menu widget title instead of the current page', async () => {
    render(
      <div>
        <nav data-menu-area>
          <div data-menu-title="World Clock">
            <span data-testid="city-spot">New York</span>
          </div>
        </nav>
        <div data-app="Overview">
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    fireEvent.pointerDown(screen.getByTestId('city-spot'), { clientX: 40, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });

    const button = screen.getByTitle('File a new feature request for this spot');
    fireEvent.pointerDown(button, { clientX: 40, clientY: 200, isPrimary: true, button: 0 });
    await act(async () => {
      fireEvent.click(button);
    });

    const featureInput = screen.getByPlaceholderText('Overview / P&L Chart') as HTMLInputElement;
    expect(featureInput.value).toBe('World Clock');
  });

  it('shows commit-and-push checked by default and appends its postfix on submit', async () => {
    render(
      <div data-app="Overview">
        <div data-feature="P&L Chart">
          <span data-testid="chart-spot">chart</span>
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    fireEvent.pointerDown(screen.getByTestId('chart-spot'), { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });

    const button = screen.getByTitle('File a new feature request for this spot');
    fireEvent.pointerDown(button, { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    await act(async () => {
      fireEvent.click(button);
    });

    const check = screen.getByLabelText('Commit and push upon completion') as HTMLInputElement;
    expect(check.checked).toBe(true);

    fireEvent.change(screen.getByPlaceholderText(/What should change/), { target: { value: 'Fix the chart' } });
    fireEvent.click(screen.getByRole('button', { name: /File request/ }));
    vi.useRealTimers();

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        'http://requests.localhost/api/requests',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            feature: 'Overview / P&L Chart',
            description: 'Fix the chart\n\nCommit and push the change upon completion.',
            parallelizable: true,
            straightToCompleted: false,
            project: 'default',
          }),
        }),
      ),
    );
  });

  it('includes Straight to Completed unchecked by default and sends straightToCompleted: true when checked', async () => {
    fetchMock.mockClear();
    render(
      <div data-app="Overview">
        <div data-feature="P&L Chart">
          <span data-testid="chart-spot">chart</span>
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    fireEvent.pointerDown(screen.getByTestId('chart-spot'), { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });

    const button = screen.getByTitle('File a new feature request for this spot');
    fireEvent.pointerDown(button, { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    await act(async () => {
      fireEvent.click(button);
    });

    const straightCheck = screen.getByLabelText('Straight to Completed') as HTMLInputElement;
    expect(straightCheck.checked).toBe(false);
    fireEvent.click(straightCheck);
    expect(straightCheck.checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /File request/ }));
    vi.useRealTimers();

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        'http://requests.localhost/api/requests',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            feature: 'Overview / P&L Chart',
            description: 'Commit and push the change upon completion.',
            parallelizable: true,
            straightToCompleted: true,
            project: 'default',
          }),
        }),
      ),
    );
  });

  it('prefills the group name for presses on menu group headers', async () => {
    // Faithful to Layout: react-beautiful-dnd marks the draggable group and its
    // drag-handle header role="button" — that must not suppress the hold.
    render(
      <div>
        <nav data-menu-area>
          <div data-menu-group="Monitoring" role="button" data-rbd-draggable-id="Monitoring">
            <div data-testid="group-spot" role="button" data-rbd-drag-handle-draggable-id="Monitoring">
              Monitoring
            </div>
          </div>
        </nav>
        <div data-app="Overview">
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    fireEvent.pointerDown(screen.getByTestId('group-spot'), { clientX: 40, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });

    const button = screen.getByTitle('File a new feature request for this spot');
    fireEvent.pointerDown(button, { clientX: 40, clientY: 200, isPrimary: true, button: 0 });
    await act(async () => {
      fireEvent.click(button);
    });

    const featureInput = screen.getByPlaceholderText('Overview / P&L Chart') as HTMLInputElement;
    expect(featureInput.value).toBe('Monitoring');
  });

  it('lets the dialog be dragged by its header to peek at the page behind', async () => {
    render(
      <div data-app="Overview">
        <div data-feature="P&L Chart">
          <span data-testid="chart-spot">chart</span>
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    fireEvent.pointerDown(screen.getByTestId('chart-spot'), { clientX: 100, clientY: 200, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    const button = screen.getByTitle('File a new feature request for this spot');
    await act(async () => {
      fireEvent.click(button);
    });

    const header = screen.getByTitle('Drag to move');
    fireEvent.mouseDown(header, { clientX: 400, clientY: 150, button: 0 });
    fireEvent.mouseMove(window, { clientX: 500, clientY: 250 });

    const dialog = document.querySelector('.suggest-dialog .modal-dialog') as HTMLElement;
    expect(dialog.style.transform).toBe('translate(100px, 100px)');

    fireEvent.mouseUp(window);
    fireEvent.mouseMove(window, { clientX: 900, clientY: 900 });
    expect(dialog.style.transform).toBe('translate(100px, 100px)');
  });

  it('opens the modal prefilled when feature-requests:open is dispatched', async () => {
    render(
      <div data-app="Dashboard">
        <SuggestionCapture getAppLabel={() => 'Dashboard'} />
      </div>
    );

    const event = new CustomEvent('feature-requests:open', {
      cancelable: true,
      detail: {
        feature: 'Dashboard / Overview',
        description: 'Verify run uuid-1234',
      },
    });
    await act(async () => {
      window.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    const featureInput = screen.getByPlaceholderText('Overview / P&L Chart') as HTMLInputElement;
    const descInput = screen.getByLabelText(/Description/i) as HTMLTextAreaElement;
    expect(featureInput.value).toBe('Dashboard / Overview');
    expect(descInput.value).toBe('Verify run uuid-1234');
  });

  it('suppresses the synthetic release click after 600ms hold on [data-menu-item] and [role="tab"]', async () => {
    const onMenuClick = vi.fn((e: React.MouseEvent) => e.preventDefault());
    const onTabClick = vi.fn();
    render(
      <div>
        <nav>
          <a href="/metrics" data-menu-item="Metrics" onClick={onMenuClick}>
            <span data-testid="menu-link">Metrics</span>
          </a>
        </nav>
        <div role="tablist">
          <button type="button" role="tab" onClick={onTabClick}>
            Details
          </button>
        </div>
        <div data-app="Overview">
          <SuggestionCapture getAppLabel={() => 'Overview'} />
        </div>
      </div>
    );

    // Long-press on menu link -> summons 💡 and suppresses release click.
    const menuLink = screen.getByTestId('menu-link');
    fireEvent.pointerDown(menuLink, { clientX: 40, clientY: 100, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    expect(screen.getByTitle('File a new feature request for this spot')).toBeTruthy();

    fireEvent.pointerUp(menuLink, { clientX: 40, clientY: 100, isPrimary: true, button: 0 });
    fireEvent.click(menuLink);
    expect(onMenuClick).not.toHaveBeenCalled();

    // Long-press on tab -> summons 💡 and suppresses release click.
    const tab = screen.getByRole('tab', { name: 'Details' });
    fireEvent.pointerDown(tab, { clientX: 80, clientY: 120, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(650);
    });
    fireEvent.pointerUp(tab, { clientX: 80, clientY: 120, isPrimary: true, button: 0 });
    fireEvent.click(tab);
    expect(onTabClick).not.toHaveBeenCalled();

    // Short-click (< 600ms) on menu link is NOT suppressed.
    fireEvent.pointerDown(menuLink, { clientX: 40, clientY: 100, isPrimary: true, button: 0 });
    act(() => {
      vi.advanceTimersByTime(100);
    });
    fireEvent.pointerUp(menuLink, { clientX: 40, clientY: 100, isPrimary: true, button: 0 });
    fireEvent.click(menuLink);
    expect(onMenuClick).toHaveBeenCalledTimes(1);
  });
});
