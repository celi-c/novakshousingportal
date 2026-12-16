import React from 'react';
import { Banner, Button, Card } from './ui';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = error.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(readable) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error && parsed.operationType) {
        readable = `Cloud sync permission error (${parsed.operationType}${parsed.path ? ` on ${parsed.path}` : ''}): ${parsed.error}`;
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, message: readable };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-lg px-4 py-12">
          <Card className="space-y-4">
            <h1 className="font-display text-2xl">Something interrupted this view</h1>
            <Banner tone="error">{this.state.message}</Banner>
            <div className="flex gap-2">
              <Button onClick={() => this.setState({ hasError: false, message: '' })}>
                Try again
              </Button>
              <Button tone="quiet" onClick={() => window.location.reload()}>
                Reload app
              </Button>
            </div>
          </Card>
        </div>
      );
    }
    return this.props.children;
  }
}
