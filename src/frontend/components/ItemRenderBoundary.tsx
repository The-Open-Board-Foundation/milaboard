import React from 'react';

/**
 * Isolate one item's renderer so malformed saved fields do not blank a view.
 * resetKey should identify only the item's renderable content, not its position.
 */
export default class ItemRenderBoundary extends React.Component<any, any> {
  state = { hasError: false, resetKey: this.props.resetKey, resetType: this.props.resetType };

  static getDerivedStateFromProps(props: any, state: any) {
    if (props.resetKey !== state.resetKey || props.resetType !== state.resetType) {
      return { hasError: false, resetKey: props.resetKey, resetType: props.resetType };
    }
    return null;
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        role="alert"
        className="rounded border px-3 py-2 text-xs"
        style={{ color: 'var(--mila-text-primary)', borderColor: 'var(--mila-column-card-border)' }}
      >
        This item could not be displayed. Its saved data is unchanged.
      </div>
    );
  }
}
