import { createHash, randomUUID } from 'node:crypto';
import { createLocalJWKSet, decodeJwt, jwtVerify, SignJWT, type JSONWebKeySet } from 'jose';
import { DEFAULT_BOARD_COLOR, DEFAULT_BOARD_ICON, getBoardTitle } from '../../shared/domain/containerContent';
import { remoteBoardUrl } from '../../shared/domain/sharedBoardShortcut';
import { countBoardContents } from '../boards/content-counts.repository';
import { publishBoardChanges } from '../boards/realtime';
import { placeSharedBoardShortcut } from '../boards/shared-board-shortcuts';
import { db } from '../database/connection';
import { fetchPublicJson, parsePublicUrl } from '../network/public-fetch';
import { federationAccount } from './federation-account';
import { getFederationConfig, resolveFederationIssuerOrigin } from './federation-config';
import { normalizeHandle } from './federation-handles';
import { getOrCreateFederationSigningKey } from './federation-keys';
import { fetchOptions, remoteOrigin } from './federation-rp.service';
import { isIdentityUserLocked } from './identity.service';

async function discover(origin: string, field: 'jwks_uri' | 'federation_inbox_endpoint') {
  const options = fetchOptions(origin);
  const metadata = await fetchPublicJson(origin + '/.well-known/openid-configuration', options) as Record<string, unknown>;
  const endpoint = parsePublicUrl(metadata[field], options.allowLocalhost);
  if (metadata.issuer !== origin || endpoint.origin !== origin) throw new Error('Invalid federation endpoint.');
  return endpoint.href;
}

export async function deliverFederatedBoardShare(request: Request, senderId: string, boardId: string, handle: string, inviteToken: string) {
  const issuer = resolveFederationIssuerOrigin(request);
  const [recipient, host] = handle.split('@');
  if (host === new URL(issuer).host) return;
  const audience = remoteOrigin(handle, issuer);
  const endpoint = await discover(audience, 'federation_inbox_endpoint');
  const board = db.query(`SELECT b.title, u.first_name, u.last_name,
      COALESCE(i.data, (SELECT json_extract(card.value, '$.data')
        FROM board_items_v2 col, json_each(col.data, '$.cards') card
        WHERE col.board_id = b.parent_board_id AND col.type = 'column'
          AND json_extract(card.value, '$.id') = b.id AND json_extract(card.value, '$.type') = 'board')) AS data
    FROM boards_v2 b JOIN users u ON u.id = b.owner_user_id
    JOIN board_invites invite ON invite.board_id = b.id AND invite.invited_handle = ?
      AND invite.token_hash = ? AND invite.revoked_at IS NULL AND invite.accepted_at IS NULL
    LEFT JOIN board_items_v2 i ON i.id = b.id AND i.type = 'board'
    WHERE b.id = ? AND u.id = ? AND b.trashed_at IS NULL`).get(
      handle, createHash('sha256').update(inviteToken).digest('hex'), boardId, senderId);
  if (!board) return;
  const data = JSON.parse(board.data || '{}');
  const invite = new URL('/' + encodeURIComponent(boardId), issuer);
  invite.searchParams.set('p', inviteToken);
  const { privateKey, kid } = await getOrCreateFederationSigningKey();
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    event: 'board.shared', recipient_handle: recipient,
    sender_name: [board.first_name, board.last_name].filter(Boolean).join(' ').trim() || 'Member',
    sender_handle: federationAccount(senderId, request).federatedHandle,
    board_id: boardId, board_title: getBoardTitle(board.title),
    board_icon: data.icon || DEFAULT_BOARD_ICON, board_color: data.color || DEFAULT_BOARD_COLOR,
    card_count: countBoardContents(db, [boardId], senderId)[boardId]?.cardCount ?? 0,
    invite_url: invite.href
  }).setProtectedHeader({ alg: 'ES256', kid }).setIssuer(issuer).setAudience(audience)
    .setIssuedAt(now).setExpirationTime(now + 120).setJti(randomUUID()).sign(privateKey);
  await fetchPublicJson(endpoint, { ...fetchOptions(audience), jsonBody: { token } });
}

export async function verifyBoardShare(request: Request, token: string) {
  const audience = resolveFederationIssuerOrigin(request);
  const { iss } = decodeJwt(token);
  if (!iss || remoteOrigin(iss, audience) !== iss) throw new Error('Invalid issuer.');
  const keys = await fetchPublicJson(await discover(iss, 'jwks_uri'), fetchOptions(iss)) as JSONWebKeySet;
  const { payload } = await jwtVerify(token, createLocalJWKSet(keys), {
    algorithms: ['ES256'], issuer: iss, audience, requiredClaims: ['exp', 'iat', 'iss', 'aud'], maxTokenAge: 120
  });
  const url = remoteBoardUrl(payload.invite_url, getFederationConfig().allowLocalhost);
  const { recipient_handle: handle, board_id: boardId, board_title: label, sender_name: sharedByName,
    board_icon: icon, board_color: color, card_count: cardCount } = payload;
  if (payload.event !== 'board.shared' || !url || new URL(url).origin !== iss
      || typeof handle !== 'string' || normalizeHandle(handle) !== handle
      || typeof boardId !== 'string' || !boardId || typeof label !== 'string' || !label.trim()
      || typeof sharedByName !== 'string' || !sharedByName.trim()
      || typeof icon !== 'string' || typeof color !== 'string'
      || typeof cardCount !== 'number' || !Number.isSafeInteger(cardCount) || cardCount < 0) {
    throw new Error('Invalid board share.');
  }
  return { handle, boardId, data: { label, icon, color, cardCount, sharedByName, remoteUrl: url, remoteOrigin: iss } };
}

export function receiveBoardShare({ handle, boardId, data }: Awaited<ReturnType<typeof verifyBoardShare>>) {
  const home = db.transaction(() => {
    const user = db.query("SELECT id FROM users WHERE account_type = 'local' AND handle = ?").get(handle);
    if (!user || isIdentityUserLocked(user.id)) return null;
    const inserted = db.query(`INSERT INTO remote_share_notifications
      (id, recipient_user_id, remote_url, board_id, board_title, sender_name, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(recipient_user_id, remote_url) DO NOTHING`)
      .run('remote_' + randomUUID(), user.id, data.remoteUrl, boardId, data.label, data.sharedByName, new Date().toISOString());
    return inserted.changes ? placeSharedBoardShortcut(user.id, data) : null;
  }).immediate();
  if (home) publishBoardChanges([home]);
}
