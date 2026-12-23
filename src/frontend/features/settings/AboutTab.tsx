import { useEffect, useState } from 'react';
import { healthPath } from '../../../shared/api/routes';
import type { BuildInfo } from '../../../shared/domain/build';
import { api } from '../../lib/api';
import { uiPx } from '../../lib/uiScale';

export default function AboutTab() {
  const [build, setBuild] = useState<BuildInfo | null>();
  useEffect(() => {
    const controller = new AbortController();
    api.get(healthPath, { signal: controller.signal, cache: 'no-store' })
      .then(setBuild)
      .catch(() => { if (!controller.signal.aborted) setBuild(null); });
    return () => controller.abort();
  }, []);

  return (
    <div style={{ maxWidth: uiPx(532) }}>
      <h2 className="mila-settings-heading" style={{ marginBottom: uiPx(27) }}>About Milaboard</h2>
      {build ? (
        <dl className="grid gap-4 text-ui-md text-body">
          {[
            ['Version', build.version ?? 'Unversioned'],
            ['Build number', build.buildNumber],
            ['Commit', build.commit],
            ['Build date (UTC)', build.buildDate]
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="font-bold text-label">{label}</dt>
              <dd className="break-all">{value ?? 'Unavailable'}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p role="status" className="text-ui-md text-body">
          {build === null ? 'Could not load build information.' : 'Loading build information…'}
        </p>
      )}
    </div>
  );
}
