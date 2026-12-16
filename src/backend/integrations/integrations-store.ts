import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Database } from 'bun:sqlite';
import { createPublicLinkPresentationStore } from '../boards/public-link-presentation.store';
import { createNotificationEmailStore } from '../notifications/email-store';
import { config } from '../config';
import type { GitProviderId, GitViewer } from './git/types';
import type { EncryptedToken } from './token-crypto';

export const integrationsDatabasePath = Bun.env.MILABOARD_INTEGRATIONS_DATABASE_PATH
  || join(dirname(config.databasePath), 'integrations.sqlite');

type IntegrationStatus = { external_username: string; created_at: string };
type OAuthState = { return_to: string };

export function createIntegrationsStore(path = integrationsDatabasePath) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const database = new Database(path, { strict: true });
  database.exec(`
    ${path === ':memory:' ? '' : 'PRAGMA journal_mode = WAL;'}
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS user_integrations (
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      external_account_id TEXT NOT NULL DEFAULT '',
      external_username TEXT NOT NULL DEFAULT '',
      encrypted_access_token TEXT NOT NULL,
      token_iv TEXT NOT NULL,
      token_tag TEXT NOT NULL,
      scopes TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, provider)
    );
    CREATE TABLE IF NOT EXISTS board_integrations (
      board_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (board_id, provider)
    );
    CREATE TABLE IF NOT EXISTS integration_oauth_states (
      state_hash TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      user_id TEXT NOT NULL,
      session_hash TEXT NOT NULL,
      return_to TEXT NOT NULL DEFAULT '/account/settings',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL
    );
  `);

  const publicLinkPresentation = createPublicLinkPresentationStore(database);
  const notificationEmail = createNotificationEmailStore(database);
  const deleteIntegration = database.transaction((userId: string, provider: GitProviderId) => {
    database.query('DELETE FROM user_integrations WHERE user_id = ? AND provider = ?').run(userId, provider);
    database.query('DELETE FROM integration_oauth_states WHERE user_id = ? AND provider = ?').run(userId, provider);
  });
  const deleteUserIntegrations = database.transaction((userId: string) => {
    database.query('DELETE FROM user_integrations WHERE user_id = ?').run(userId);
    database.query('DELETE FROM integration_oauth_states WHERE user_id = ?').run(userId);
    notificationEmail.remove(userId);
    publicLinkPresentation.removeOwner(userId);
  });

  return {
    notificationEmail,
    publicLinkPresentation,
    close: () => database.close(),
    getBoardRepo: (boardId: string, provider: GitProviderId) => database.query<{ owner: string; repo: string }, [string, string]>(
      'SELECT owner, repo FROM board_integrations WHERE board_id = ? AND provider = ?'
    ).get(boardId, provider),
    setBoardRepo(boardId: string, provider: GitProviderId, owner: string, repo: string, userId: string) {
      database.query(`INSERT INTO board_integrations (board_id, provider, owner, repo, updated_by)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT (board_id, provider) DO UPDATE SET
          owner = excluded.owner, repo = excluded.repo, updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`)
        .run(boardId, provider, owner, repo, userId);
    },
    clearBoardRepo(boardId: string, provider: GitProviderId) {
      database.query('DELETE FROM board_integrations WHERE board_id = ? AND provider = ?').run(boardId, provider);
    },
    getStatus: (userId: string, provider: GitProviderId) => database.query<IntegrationStatus, [string, string]>(
      'SELECT external_username, created_at FROM user_integrations WHERE user_id = ? AND provider = ?'
    ).get(userId, provider),
    getToken: (userId: string, provider: GitProviderId) => database.query<EncryptedToken, [string, string]>(
      'SELECT encrypted_access_token, token_iv, token_tag FROM user_integrations WHERE user_id = ? AND provider = ?'
    ).get(userId, provider),
    upsertToken(userId: string, provider: GitProviderId, viewer: GitViewer, token: EncryptedToken, scopes: string) {
      database.query(`INSERT INTO user_integrations
        (user_id, provider, external_account_id, external_username, encrypted_access_token, token_iv, token_tag, scopes, metadata_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, provider) DO UPDATE SET
          external_account_id = excluded.external_account_id, external_username = excluded.external_username,
          encrypted_access_token = excluded.encrypted_access_token, token_iv = excluded.token_iv,
          token_tag = excluded.token_tag, scopes = excluded.scopes, metadata_json = excluded.metadata_json,
          created_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP`)
        .run(userId, provider, viewer.accountId, viewer.username, token.encrypted_access_token,
          token.token_iv, token.token_tag, scopes, JSON.stringify({ avatarUrl: viewer.avatarUrl }));
    },
    saveOAuthState: database.transaction((hash: string, provider: GitProviderId, userId: string, sessionHash: string, returnTo: string, expiresAt: string) => {
      database.query('DELETE FROM integration_oauth_states WHERE expires_at <= ? OR (provider = ? AND session_hash = ?)')
        .run(new Date().toISOString(), provider, sessionHash);
      database.query(`INSERT INTO integration_oauth_states (state_hash, provider, user_id, session_hash, return_to, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(hash, provider, userId, sessionHash, returnTo, expiresAt);
    }),
    consumeOAuthState: (hash: string, provider: GitProviderId, userId: string, sessionHash: string) =>
      database.query<OAuthState, [string, string, string, string, string]>(`DELETE FROM integration_oauth_states
        WHERE state_hash = ? AND provider = ? AND user_id = ? AND session_hash = ?
          AND expires_at > ? RETURNING return_to`).get(hash, provider, userId, sessionHash, new Date().toISOString()),
    deleteIntegration,
    deleteUserIntegrations
  };
}
