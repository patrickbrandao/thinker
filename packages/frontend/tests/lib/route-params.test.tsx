import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { safeDecodeURIComponent, useAgentNameParam } from '../../src/lib/route-params';

function Probe() {
  return <div data-testid="agent">{useAgentNameParam()}</div>;
}

describe('route-params (149)', () => {
  it('safely decodes valid URI components and returns malformed escapes without throwing', () => {
    expect(safeDecodeURIComponent('my%20agent')).toBe('my agent');
    expect(safeDecodeURIComponent('%E0%A4%A')).toBe('%E0%A4%A');
  });

  it('useAgentNameParam reads and decodes :agentName cleanly', () => {
    render(
      <MemoryRouter initialEntries={['/harnesses/demo-bot/overview']}>
        <Routes>
          <Route path="/harnesses/:agentName/overview" element={<Probe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('agent').textContent).toBe('demo-bot');
  });
});
