import { githubIntegrationCallbackPath, githubWebhookPath } from '../../shared/api/routes';
import { adminStore } from '../admin/admin-instance';
import { config } from '../config';
import { decryptToken, encryptToken, integrationSecretSource, isTokenStorageConfigured, type EncryptedToken } from './token-crypto';

export type GitHubSettingSource = 'env' | 'admin' | 'none';

const KEYS = {
  clientId: 'github_client_id',
  clientSecret: 'github_client_secret',
  redirectUri: 'github_redirect_uri',
  webhookSecret: 'github_webhook_secret'
} as const;

export const readSetting = (key: string) => {
  try { return adminStore.getSetting(key) || ''; } catch { return ''; }
};

// Secrets in admin.sqlite are encrypted with the integration secret.
export const readSecret = (key: string) => {
  const raw = readSetting(key);
  if (!raw) return '';
  try { return decryptToken(JSON.parse(raw) as EncryptedToken); } catch { return ''; }
};

export const writeSecret = (key: string, value: string) => {
  if (value) adminStore.setSetting(key, JSON.stringify(encryptToken(value)));
  else adminStore.deleteSetting(key);
};

export const appOrigin = () => config.publicOrigin ? new URL(config.publicOrigin).origin : `http://localhost:${config.frontendPort}`;

export const defaultGitHubRedirectUri = () => appOrigin() + githubIntegrationCallbackPath;
export const gitHubWebhookUrl = () => appOrigin() + githubWebhookPath;

// Environment values take precedence over values saved in the admin panel.
export function getEffectiveGitHubConfig() {
  const envOAuth = Boolean(config.githubClientId);
  const clientId = envOAuth ? config.githubClientId : readSetting(KEYS.clientId);
  const clientSecret = envOAuth ? config.githubClientSecret : readSecret(KEYS.clientSecret);
  const redirectUri = envOAuth ? config.githubRedirectUri : (readSetting(KEYS.redirectUri) || defaultGitHubRedirectUri());
  const envWebhook = Boolean(config.githubWebhookSecret);
  const webhookSecret = envWebhook ? config.githubWebhookSecret : readSecret(KEYS.webhookSecret);
  const oauthConfigured = Boolean(clientId && clientSecret && redirectUri);
  return {
    clientId,
    clientSecret,
    redirectUri,
    webhookSecret,
    oauthConfigured,
    webhookConfigured: Boolean(webhookSecret),
    tokenStorageConfigured: isTokenStorageConfigured(),
    sources: {
      oauth: (envOAuth ? 'env' : clientId || clientSecret ? 'admin' : 'none') as GitHubSettingSource,
      webhook: (envWebhook ? 'env' : webhookSecret ? 'admin' : 'none') as GitHubSettingSource,
      secret: integrationSecretSource()
    }
  };
}

export function getGitHubAdminStatus() {
  const effective = getEffectiveGitHubConfig();
  return {
    clientId: effective.clientId,
    hasClientSecret: Boolean(effective.clientSecret),
    redirectUri: effective.sources.oauth === 'env' ? effective.redirectUri : readSetting(KEYS.redirectUri),
    defaultRedirectUri: defaultGitHubRedirectUri(),
    webhookUrl: gitHubWebhookUrl(),
    hasWebhookSecret: effective.webhookConfigured,
    oauthConfigured: effective.oauthConfigured,
    tokenStorageConfigured: effective.tokenStorageConfigured,
    sources: effective.sources
  };
}

export function validateGitHubRedirectUri(value: string) {
  let redirect: URL;
  try { redirect = new URL(value); } catch { return 'Redirect URI must be an absolute URL.'; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(redirect.hostname);
  if (!['http:', 'https:'].includes(redirect.protocol) || (redirect.protocol !== 'https:' && !local)
      || redirect.username || redirect.password || redirect.search || redirect.hash || redirect.pathname !== githubIntegrationCallbackPath) {
    return 'Redirect URI must use HTTPS and the ' + githubIntegrationCallbackPath + ' path.';
  }
  return null;
}

export type GitHubAdminUpdate = {
  clientId?: string;
  clientSecret?: string;
  clearClientSecret?: boolean;
  redirectUri?: string;
  webhookSecret?: string;
  clearWebhookSecret?: boolean;
};

// Empty secret fields keep the saved value unless a clear flag is set.
export function saveGitHubAdminSettings(update: GitHubAdminUpdate) {
  const changed: string[] = [];
  if (!config.githubClientId) {
    if (update.clientId !== undefined) {
      if (update.clientId) adminStore.setSetting(KEYS.clientId, update.clientId);
      else adminStore.deleteSetting(KEYS.clientId);
      changed.push('client id');
    }
    if (update.clearClientSecret) { writeSecret(KEYS.clientSecret, ''); changed.push('client secret cleared'); }
    else if (update.clientSecret) { writeSecret(KEYS.clientSecret, update.clientSecret); changed.push('client secret'); }
    if (update.redirectUri !== undefined) {
      if (update.redirectUri) adminStore.setSetting(KEYS.redirectUri, update.redirectUri);
      else adminStore.deleteSetting(KEYS.redirectUri);
      changed.push('redirect uri');
    }
  }
  if (!config.githubWebhookSecret) {
    if (update.clearWebhookSecret) { writeSecret(KEYS.webhookSecret, ''); changed.push('webhook secret cleared'); }
    else if (update.webhookSecret) { writeSecret(KEYS.webhookSecret, update.webhookSecret); changed.push('webhook secret'); }
  }
  return changed;
}
