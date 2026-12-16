import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

// Load after the placeholder commits so the component can mount as soon as its module is ready.
export function onDemandComponent<Props extends object>(
  load: () => Promise<{ default: ComponentType<Props> }>,
  options: {
    getLoaded?: () => ComponentType<Props> | undefined;
    loading?: ReactNode | ((props: Props) => ReactNode);
    onError?: (retry: () => void, props: Props) => ReactNode;
  } = {}
) {
  let loaded: ComponentType<Props> | undefined;
  let pending: Promise<ComponentType<Props>> | undefined;

  function loadComponent() {
    pending ??= Promise.resolve().then(load).then(
      ({ default: Component }) => {
        loaded = Component;
        return Component;
      },
      (error: unknown) => {
        pending = undefined;
        throw error;
      }
    );
    return pending;
  }

  return function OnDemandComponent(props: Props) {
    const [Component, setComponent] = useState(() => loaded ?? options.getLoaded?.());
    const [failure, setFailure] = useState<{ error: unknown } | null>(null);

    useEffect(() => {
      if (Component || failure) return;
      let active = true;
      loadComponent().then(
        (result) => { if (active) setComponent(() => result); },
        (error: unknown) => { if (active) setFailure({ error }); }
      );
      return () => { active = false; };
    }, [Component, failure]);

    if (Component) return <Component {...props} />;
    if (failure) {
      if (options.onError) return options.onError(() => setFailure(null), props);
      throw failure.error;
    }
    return typeof options.loading === 'function' ? options.loading(props) : options.loading ?? null;
  };
}
