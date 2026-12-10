import { useEffect, useState } from 'react';
import { Banner, Button, PasswordInput } from '@the-open-board-foundation/milaboard-design/react';
import {
  githubIntegrationPath, githubIntegrationStartPath, githubIntegrationTokenPath, integrationsPath
} from '../../../shared/api/routes';
import { api } from '../../lib/api';

type Integration = {
  provider: string;
  displayName: string;
  oauthConfigured: boolean;
  tokenStorageConfigured: boolean;
  connected: boolean;
  username: string | null;
  connectedAt: string | null;
};

const callbackErrors: Record<string, string> = {
  denied: 'GitHub authorization was canceled.',
  invalid_state: 'The GitHub connection expired. Start again from this tab.',
  unavailable: 'GitHub authorization is unavailable.'
};

const findGitHub = (result: { integrations: Integration[] }) => result.integrations.find(item => item.provider === 'github') ?? null;

export default function IntegrationsTab({ callbackResult }: { callbackResult: string | null }) {
  const [github, setGitHub] = useState<Integration | null>(null);
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => callbackResult && callbackResult !== 'connected'
    ? callbackErrors[callbackResult] || 'Could not connect GitHub. Try again.' : '');
  const [status, setStatus] = useState(callbackResult === 'connected' ? 'GitHub connected.' : '');

  useEffect(() => {
    const controller = new AbortController();
    api.get(integrationsPath, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setGitHub(findGitHub(result));
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not load integrations.');
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, []);

  const run = async (action: 'token' | 'oauth' | 'disconnect') => {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (action === 'oauth') {
        const { authorizationUrl } = await api.post(githubIntegrationStartPath, { returnTo: '/account/settings' });
        const url = new URL(authorizationUrl);
        if (url.origin !== 'https://github.com' || url.pathname !== '/login/oauth/authorize' || url.username || url.password) {
          throw new Error('The GitHub authorization address is invalid.');
        }
        window.location.assign(url.href);
        return;
      }
      const result = action === 'token'
        ? await api.post(githubIntegrationTokenPath, { token })
        : await api.delete(githubIntegrationPath);
      setGitHub(findGitHub(result));
      setToken('');
      setStatus(action === 'token' ? 'GitHub connected.' : 'GitHub disconnected.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the GitHub connection.');
    } finally {
      setBusy(false);
    }
  };

  return <section className="space-y-4">
    <h2 className="text-ui-xl font-bold text-heading">GitHub</h2>
    <p className="text-ui-md text-label">Public GitHub links work without a connected account. Connect an account to load previews for private repositories you can access.</p>
    <p className="text-ui-md text-muted">People who can see a board can read the GitHub details saved on its cards.</p>
    {loading && <p role="status" className="text-ui-md text-muted">Loading integrations…</p>}
    {status && <p role="status" className="text-ui-md text-label">{status}</p>}
    {error && <Banner variant="err" role="alert">{error}</Banner>}
    {github && <>
      <p className="text-ui-md text-label">{github.connected ? <>Connected as <strong>{github.username}</strong></> : 'GitHub is disconnected.'}</p>
      {github.connected && <Button type="button" variant="ghost" disabled={busy} onClick={() => void run('disconnect')}>Disconnect GitHub</Button>}
      {!github.connected && !github.tokenStorageConfigured && <p className="text-ui-md text-muted">This server has disabled GitHub connections.</p>}
      {!github.connected && github.oauthConfigured && github.tokenStorageConfigured && <div className="space-y-2">
        <Button type="button" variant="primary" disabled={busy} onClick={() => void run('oauth')}>Connect with GitHub</Button>
        <p className="text-ui-md text-muted">GitHub OAuth requests repository access. Use a fine-grained token to limit access to selected repositories.</p>
      </div>}
      {!github.connected && github.tokenStorageConfigured && <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        if (token.trim()) void run('token');
      }}>
        <label className="block text-ui-md font-semibold text-label" htmlFor="github-integration-token">Personal access token</label>
        <PasswordInput id="github-integration-token" autoComplete="off" maxLength={2048} value={token}
          disabled={busy} onChange={event => setToken(event.target.value)} />
        <Button type="submit" variant="primary" disabled={busy || !token.trim()}>Connect with token</Button>
      </form>}
    </>}
  </section>;
}
