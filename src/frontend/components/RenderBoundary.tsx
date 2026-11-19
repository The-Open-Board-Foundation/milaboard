import React from 'react';

interface RenderBoundaryProps {
  children: React.ReactNode;
  /** Shown after an error. Receives the error so the notice can show it. */
  fallback?: ((error: Error) => React.ReactNode) | React.ReactNode;
  /** The boundary tries again when this value changes. */
  resetKey?: unknown;
}

interface RenderBoundaryState {
  error: Error | null;
  resetKey: unknown;
}

/** Keeps one failed subtree from unmounting the whole app. */
export default class RenderBoundary extends React.Component<RenderBoundaryProps, RenderBoundaryState> {
  state: RenderBoundaryState = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromProps(props: RenderBoundaryProps, state: RenderBoundaryState) {
    return props.resetKey !== state.resetKey ? { error: null, resetKey: props.resetKey } : null;
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Render error caught by boundary', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { fallback = null } = this.props;
    return typeof fallback === 'function' ? fallback(error) : fallback;
  }
}
