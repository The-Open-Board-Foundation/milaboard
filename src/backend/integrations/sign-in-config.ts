import { adminStore } from '../admin/admin-instance';
import { config } from '../config';
import { appOrigin, readSecret, readSetting, writeSecret } from './github-config';

export type SettingSource = 'env' | 'admin' | 'none';

export const GOOGLE_CALLBACK_PATH = '/api/auth/google/callback';
export const APPLE_CALLBACK_PATH = '/api/auth/apple/callback';

const KEYS = {
  googleClientId: 'google_client_id',
  googleClientSecret: 'google_client_secret',
  googleRedirectUri: 'google_redirect_uri',
  appleClientId: 'apple_client_id',
  appleTeamId: 'apple_team_id',
  appleKeyId: 'apple_key_id',
  applePrivateKey: 'apple_private_key',
  appleRedirectUri: 'apple_redirect_uri',
  smtpHost: 'smtp_host',
  smtpPort: 'smtp_port',
  smtpTls: 'smtp_tls',
  smtpFrom: 'smtp_from',
  smtpUser: 'smtp_user',
  smtpPassword: 'smtp_password',
  smtpTlsCa: 'smtp_tls_ca'
} as const;

const writeSetting = (key: string, value: string) => {
  if (value) adminStore.setSetting(key, value);
  else adminStore.deleteSetting(key);
};

const source = (env: boolean, admin: boolean): SettingSource => env ? 'env' : admin ? 'admin' : 'none';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

const redirectProblem = (value: string, path: string, appleRules: boolean) => {
  let redirect: URL;
  try { redirect = new URL(value); } catch { return 'Redirect URI must be an absolute URL.'; }
  const local = LOCAL_HOSTS.includes(redirect.hostname);
  const httpsRequired = appleRules || config.isProduction || !local;
  if (!['http:', 'https:'].includes(redirect.protocol) || (redirect.protocol !== 'https:' && httpsRequired)
      || (appleRules && local)
      || redirect.username || redirect.password || redirect.search || redirect.hash || redirect.pathname !== path) {
    return appleRules
      ? 'Redirect URI must be a public HTTPS URL with the ' + path + ' path.'
      : 'Redirect URI must use HTTPS and the ' + path + ' path.';
  }
  if ((appleRules || config.isProduction) && config.publicOrigin && redirect.origin !== new URL(config.publicOrigin).origin) {
    return 'Redirect URI must use MILABOARD_PUBLIC_ORIGIN.';
  }
  return null;
};

// Google sign-in. Environment values take precedence over values saved in the admin panel.
export const defaultGoogleRedirectUri = () => appOrigin() + GOOGLE_CALLBACK_PATH;
export const validateGoogleRedirectUri = (value: string) => redirectProblem(value, GOOGLE_CALLBACK_PATH, false);

export function getEffectiveGoogleConfig() {
  const env = Boolean(config.googleClientId);
  const clientId = env ? config.googleClientId : readSetting(KEYS.googleClientId);
  const clientSecret = env ? config.googleClientSecret : readSecret(KEYS.googleClientSecret);
  const savedRedirect = env ? '' : readSetting(KEYS.googleRedirectUri);
  const redirectUri = env ? config.googleRedirectUri : savedRedirect || defaultGoogleRedirectUri();
  return {
    clientId,
    clientSecret,
    redirectUri,
    savedRedirect,
    enabled: Boolean(clientId && clientSecret && redirectUri),
    source: source(env, Boolean(clientId || clientSecret))
  };
}

export function getGoogleAdminStatus() {
  const effective = getEffectiveGoogleConfig();
  return {
    clientId: effective.clientId,
    hasClientSecret: Boolean(effective.clientSecret),
    redirectUri: effective.source === 'env' ? effective.redirectUri : effective.savedRedirect,
    defaultRedirectUri: defaultGoogleRedirectUri(),
    configured: effective.enabled,
    source: effective.source
  };
}

export type GoogleAdminUpdate = { clientId?: string; clientSecret?: string; clearClientSecret?: boolean; redirectUri?: string };

// Empty secret fields keep the saved value unless a clear flag is set.
export function saveGoogleAdminSettings(update: GoogleAdminUpdate) {
  const changed: string[] = [];
  if (config.googleClientId) return changed;
  if (update.clientId !== undefined) { writeSetting(KEYS.googleClientId, update.clientId); changed.push('client id'); }
  if (update.clearClientSecret) { writeSecret(KEYS.googleClientSecret, ''); changed.push('client secret cleared'); }
  else if (update.clientSecret) { writeSecret(KEYS.googleClientSecret, update.clientSecret); changed.push('client secret'); }
  if (update.redirectUri !== undefined) { writeSetting(KEYS.googleRedirectUri, update.redirectUri); changed.push('redirect uri'); }
  return changed;
}

// Apple sign-in. An environment key path takes precedence over a PEM key saved in the admin panel.
export const defaultAppleRedirectUri = () => appOrigin() + APPLE_CALLBACK_PATH;
export const validateAppleRedirectUri = (value: string) => redirectProblem(value, APPLE_CALLBACK_PATH, true);

export function getEffectiveAppleConfig() {
  const env = Boolean(config.appleClientId);
  const clientId = env ? config.appleClientId : readSetting(KEYS.appleClientId);
  const teamId = env ? config.appleTeamId : readSetting(KEYS.appleTeamId);
  const keyId = env ? config.appleKeyId : readSetting(KEYS.appleKeyId);
  const privateKeyPath = env ? config.applePrivateKeyPath : '';
  const privateKey = env ? '' : readSecret(KEYS.applePrivateKey);
  const savedRedirect = env ? '' : readSetting(KEYS.appleRedirectUri);
  const redirectUri = env ? config.appleRedirectUri : savedRedirect || defaultAppleRedirectUri();
  const redirectValid = env || validateAppleRedirectUri(redirectUri) === null;
  return {
    clientId,
    teamId,
    keyId,
    privateKeyPath,
    privateKey,
    redirectUri,
    savedRedirect,
    enabled: Boolean(clientId && teamId && keyId && (privateKeyPath || privateKey) && redirectUri && redirectValid),
    source: source(env, Boolean(clientId || teamId || keyId || privateKey))
  };
}

export function getAppleAdminStatus() {
  const effective = getEffectiveAppleConfig();
  return {
    clientId: effective.clientId,
    teamId: effective.teamId,
    keyId: effective.keyId,
    hasPrivateKey: Boolean(effective.privateKeyPath || effective.privateKey),
    redirectUri: effective.source === 'env' ? effective.redirectUri : effective.savedRedirect,
    defaultRedirectUri: defaultAppleRedirectUri(),
    configured: effective.enabled,
    source: effective.source
  };
}

export type AppleAdminUpdate = {
  clientId?: string;
  teamId?: string;
  keyId?: string;
  privateKey?: string;
  clearPrivateKey?: boolean;
  redirectUri?: string;
};

export function saveAppleAdminSettings(update: AppleAdminUpdate) {
  const changed: string[] = [];
  if (config.appleClientId) return changed;
  if (update.clientId !== undefined) { writeSetting(KEYS.appleClientId, update.clientId); changed.push('client id'); }
  if (update.teamId !== undefined) { writeSetting(KEYS.appleTeamId, update.teamId); changed.push('team id'); }
  if (update.keyId !== undefined) { writeSetting(KEYS.appleKeyId, update.keyId); changed.push('key id'); }
  if (update.clearPrivateKey) { writeSecret(KEYS.applePrivateKey, ''); changed.push('private key cleared'); }
  else if (update.privateKey) { writeSecret(KEYS.applePrivateKey, update.privateKey); changed.push('private key'); }
  if (update.redirectUri !== undefined) { writeSetting(KEYS.appleRedirectUri, update.redirectUri); changed.push('redirect uri'); }
  return changed;
}

// SMTP delivery for password reset and invitation emails.
export type SmtpTlsMode = 'implicit' | 'starttls';

export function getEffectiveSmtpConfig() {
  const env = Boolean(config.passwordResetSmtpHost);
  const savedPort = Number.parseInt(readSetting(KEYS.smtpPort), 10);
  const savedTls = readSetting(KEYS.smtpTls);
  const host = env ? config.passwordResetSmtpHost : readSetting(KEYS.smtpHost);
  const port = env ? config.passwordResetSmtpPort : Number.isInteger(savedPort) && savedPort >= 1 && savedPort <= 65535 ? savedPort : 465;
  const tls = (env ? config.passwordResetSmtpTls : savedTls === 'starttls' ? 'starttls' : 'implicit') as SmtpTlsMode;
  const from = env ? config.passwordResetFrom : readSetting(KEYS.smtpFrom);
  const user = env ? config.passwordResetSmtpUser : readSetting(KEYS.smtpUser);
  const password = env ? config.passwordResetSmtpPassword : readSecret(KEYS.smtpPassword);
  const tlsCaPath = env ? config.passwordResetSmtpTlsCa : '';
  const tlsCa = env ? '' : readSecret(KEYS.smtpTlsCa);
  return {
    host,
    port,
    tls,
    from,
    user,
    password,
    tlsCaPath,
    tlsCa,
    enabled: Boolean(config.publicOrigin && host && from && Boolean(user) === Boolean(password)),
    source: source(env, Boolean(host || from || user || password))
  };
}

export function getSmtpAdminStatus() {
  const effective = getEffectiveSmtpConfig();
  return {
    host: effective.host,
    port: effective.port,
    tls: effective.tls,
    from: effective.from,
    user: effective.user,
    hasPassword: Boolean(effective.password),
    hasTlsCa: Boolean(effective.tlsCaPath || effective.tlsCa),
    publicOriginConfigured: Boolean(config.publicOrigin),
    configured: effective.enabled,
    source: effective.source
  };
}

export type SmtpAdminUpdate = {
  host?: string;
  port?: number;
  tls?: SmtpTlsMode;
  from?: string;
  user?: string;
  password?: string;
  clearPassword?: boolean;
  tlsCa?: string;
  clearTlsCa?: boolean;
};

export function saveSmtpAdminSettings(update: SmtpAdminUpdate) {
  const changed: string[] = [];
  if (config.passwordResetSmtpHost) return changed;
  if (update.host !== undefined) { writeSetting(KEYS.smtpHost, update.host); changed.push('host'); }
  if (update.port !== undefined) { writeSetting(KEYS.smtpPort, String(update.port)); changed.push('port'); }
  if (update.tls !== undefined) { writeSetting(KEYS.smtpTls, update.tls); changed.push('tls'); }
  if (update.from !== undefined) { writeSetting(KEYS.smtpFrom, update.from); changed.push('from'); }
  if (update.user !== undefined) { writeSetting(KEYS.smtpUser, update.user); changed.push('user'); }
  if (update.clearPassword) { writeSecret(KEYS.smtpPassword, ''); changed.push('password cleared'); }
  else if (update.password) { writeSecret(KEYS.smtpPassword, update.password); changed.push('password'); }
  if (update.clearTlsCa) { writeSecret(KEYS.smtpTlsCa, ''); changed.push('tls ca cleared'); }
  else if (update.tlsCa) { writeSecret(KEYS.smtpTlsCa, update.tlsCa); changed.push('tls ca'); }
  return changed;
}
