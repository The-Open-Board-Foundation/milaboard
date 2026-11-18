import { getInvitationFromPath, hasAuthDestinationInPath } from './routes';

export function getSafeAuthReturnTo(value: any) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '';
  try {
    const target = new URL(value, window.location.origin);
    if (target.origin !== window.location.origin) return '';
    if (['/login', '/register', '/forgotten-password', '/reset-password'].includes(target.pathname)) return '';
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return '';
  }
}

export function getAuthReturnTo() {
  if (hasAuthDestinationInPath()) {
    const target = new URL(`${window.location.pathname}${window.location.search}`, window.location.origin);
    const invitation = getInvitationFromPath();
    if (invitation?.token && !target.searchParams.has('p')) target.searchParams.set('p', invitation.token);
    return `${target.pathname}${target.search}${target.hash}`;
  }
  return getSafeAuthReturnTo(new URLSearchParams(window.location.search).get('returnTo'));
}
