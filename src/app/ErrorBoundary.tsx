import { Component } from "react";
import type { ErrorInfo, ReactNode } from "react";

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Job Listing Sifter crashed", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="boot-screen">
          <h1>Something went wrong</h1>
          <p>{this.state.error.message}</p>
          <button type="button" className="btn btn--primary btn--md" onClick={() => window.location.reload()}>
            Reload the extension page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
