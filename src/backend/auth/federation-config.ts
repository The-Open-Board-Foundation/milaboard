import { adminStore } from '../admin/admin-instance';
import { config } from '../config';

function setting(key: string) {
  return Bun.env[`MILABOARD_${key.toUpperCase()}`]?.trim() || adminStore.getSetting(key)?.trim() || '';
}

function domains(key: string) {
  return setting(key).toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
}

export function getFederationConfig() {
  const enabled = setting('federation_enabled');
  return {
    enabled: (!config.isProduction || Boolean(config.publicOrigin))
      && (enabled ? enabled === 'true' || enabled === '1' : Boolean(config.publicOrigin)),
    allowedDomains: domains('federation_allowed_domains'),
    blockedDomains: domains('federation_blocked_domains'),
    allowLocalhost: !config.isProduction && Bun.env.MILABOARD_FEDERATION_ALLOW_LOCALHOST === 'true'
  };
}

export function isFederationDomainAllowed(hostname: string) {
  const { allowedDomains, blockedDomains, allowLocalhost } = getFederationConfig();
  const host = hostname.toLowerCase();
  if (['localhost', '127.0.0.1', '[::1]'].includes(host) && !allowLocalhost) return false;
  return !blockedDomains.includes(host) && (!allowedDomains.length || allowedDomains.includes(host));
}

export function resolveFederationIssuerOrigin(request: Request) {
  if (config.publicOrigin) return new URL(config.publicOrigin).origin;
  if (config.isProduction) throw new Error('Missing federation issuer.');
  return new URL(request.url).origin;
}
