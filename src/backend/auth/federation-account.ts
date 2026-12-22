import { db } from '../database/connection';
import { getFederationConfig, resolveFederationIssuerOrigin } from './federation-config';
import { ensureLocalHandle } from './federation-handles';

export function federationAccount(userId: string, request: Request) {
  const account = db.query(`SELECT u.account_type, f.handle FROM users u
    LEFT JOIN federated_identities f ON f.user_id = u.id WHERE u.id = ?`).get(userId);
  if (account?.account_type === 'federated') {
    return { accountType: 'federated', federatedHandle: account.handle };
  }
  const federatedHandle = getFederationConfig().enabled && account
    ? ensureLocalHandle(db, userId) + '@' + new URL(resolveFederationIssuerOrigin(request)).host : null;
  return { accountType: 'local', federatedHandle };
}
