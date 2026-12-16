import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { LiveSessionWindowsProvider } from '../../src/components/live-session/LiveSessionWindows';
import { writeLiveWindows } from '../../src/components/live-session/live-windows-store';
import { LiveSessionFeed } from '../../src/services/live-session-feed';
import { wallTileBudget } from '../../src/pages/LiveAgents';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readyState = 1;
  close = vi.fn(() => {
    this.readyState = 2;
  });
  addEventListener = vi.fn();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
}

describe('LiveSessionWindowsProvider HTTP/1.1 and multi-tab budget (073)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    FakeEventSource.instances = [];
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { nextHopProtocol: 'http/1.1' } as PerformanceNavigationTiming,
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('caps auto-connected restored live windows to 2 across two simultaneous tabs over HTTP/1.1', () => {
    writeLiveWindows({
      open: [
        { sessionId: 's1', live: true, slot: 0 },
        { sessionId: 's2', live: true, slot: 1 },
        { sessionId: 's3', live: true, slot: 2 },
        { sessionId: 's4', live: true, slot: 3 },
      ],
      stack: ['s1', 's2', 's3', 's4'],
      prefs: {},
    });

    const createFeed = (id: string, live: boolean) =>
      new LiveSessionFeed(id, {
        live,
        EventSource: FakeEventSource as unknown as typeof EventSource,
      });

    // Tab 1 restores 4 windows over HTTP/1.1 -> only 2 auto-connect, 2 stay paused.
    const tab1 = render(
      <LiveSessionWindowsProvider createFeed={createFeed}>
        <div>tab-1</div>
      </LiveSessionWindowsProvider>,
    );
    expect(FakeEventSource.instances).toHaveLength(2);

    // Tab 2 opens simultaneously with the same saved localStorage windows ->
    // 0 additional EventSources auto-open because Tab 1 already holds 2 live connections.
    const tab2 = render(
      <LiveSessionWindowsProvider createFeed={createFeed}>
        <div>tab-2</div>
      </LiveSessionWindowsProvider>,
    );
    expect(FakeEventSource.instances).toHaveLength(2);

    // Clicking "Resume" on one paused window explicitly opens its feed.
    const resumeButtons = screen.getAllByRole('button', { name: /resume|retomar/i });
    expect(resumeButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(resumeButtons[0]!);
    expect(FakeEventSource.instances).toHaveLength(3);

    tab1.unmount();
    tab2.unmount();
  });

  it('subtracts dashboard SSE and open floating windows from embedded wallTileBudget over HTTP/1.1', () => {
    expect(wallTileBudget(false, 0)).toBe(3);
    expect(wallTileBudget(true, 0)).toBe(2);
    expect(wallTileBudget(true, 1)).toBe(1);
    expect(wallTileBudget(true, 2)).toBe(1);

    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { nextHopProtocol: 'h2' } as PerformanceNavigationTiming,
    ]);
    expect(wallTileBudget(true, 4)).toBe(16);
  });
});
