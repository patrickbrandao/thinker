import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import ErrorState from './ErrorState.js';

interface Props {
  children: ReactNode;
  /** Changing this key clears the caught error (e.g. pathname on navigation). */
  resetKey?: string;
}

interface State {
  error: unknown;
}

/**
 * Top-level error boundary so unexpected render or chunk-loading exceptions
 * show a recoverable error screen with a reload action instead of a blank page.
 */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[AppErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.error !== null && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render(): ReactNode {
    if (this.state.error !== null) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center p-6">
          <ErrorState error={this.state.error} onRetry={() => window.location.reload()} />
        </div>
      );
    }
    return this.props.children;
  }
}

/** Wraps routes inside a BrowserRouter so navigating to another path resets the boundary. */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <AppErrorBoundary resetKey={pathname}>{children}</AppErrorBoundary>;
}
