import { describe, expect, it, vi, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, Link } from 'react-router';
import { RouteErrorBoundary } from '../../src/components/AppErrorBoundary';
import { safeDecodeURIComponent } from '../../src/lib/route-params';

function Boom(): never {
  throw new Error('render explosion');
}

describe('AppErrorBoundary / RouteErrorBoundary (070)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('catches render errors, shows ErrorState with retry, and resets when navigating to another route', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { reload },
      writable: true,
      configurable: true,
    });

    render(
      <MemoryRouter initialEntries={['/broken']}>
        <nav>
          <Link to="/ok">Go home</Link>
        </nav>
        <RouteErrorBoundary>
          <Routes>
            <Route path="/broken" element={<Boom />} />
            <Route path="/ok" element={<div>Recovered page</div>} />
          </Routes>
        </RouteErrorBoundary>
      </MemoryRouter>,
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('render explosion');

    fireEvent.click(screen.getByRole('button', { name: /try again|tentar/i }));
    expect(reload).toHaveBeenCalledOnce();

    // Navigating to a healthy route resets the error boundary.
    fireEvent.click(screen.getByRole('link', { name: 'Go home' }));
    expect(screen.getByText('Recovered page')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('safeDecodeURIComponent decodes valid escapes and returns raw input on malformed percent sequences', () => {
    expect(safeDecodeURIComponent('my%20agent')).toBe('my agent');
    expect(safeDecodeURIComponent('%')).toBe('%');
    expect(safeDecodeURIComponent('%E0%A4%A')).toBe('%E0%A4%A');
  });
});
