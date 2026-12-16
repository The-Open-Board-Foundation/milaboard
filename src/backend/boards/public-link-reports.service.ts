import { adminStore } from '../admin/admin-instance';
import type { PublicReportReason } from '../admin/public-report.store';
import { db } from '../database/connection';
import { getPublicLinkReviewTarget, publicLinkPasswordStatus, publicLinkSessionIsValid } from './public-links.service';

export const submitPublicLinkReport = db.transaction((
  token: string, sessionHash: string | null, reason: PublicReportReason, isRateLimited: () => boolean
) => {
  const status = publicLinkPasswordStatus(token);
  if (status.status === 'invalid') return 'not-found';
  if (status.status === 'protected' && !publicLinkSessionIsValid(token, sessionHash)) return 'password-required';
  const target = getPublicLinkReviewTarget(status.boardId);
  if (!target) return 'not-found';
  if (isRateLimited()) return 'limited';
  adminStore.publicReports.add(status.boardId, target.fingerprint, reason);
  return 'ok';
}).immediate;

export const listActivePublicLinkReports = db.transaction(() => {
  const results = [];
  const targets = new Map<string, ReturnType<typeof getPublicLinkReviewTarget>>();
  for (const { id, boardId, fingerprint, reason, createdAt, resolvedAt } of adminStore.publicReports.list()) {
    if (!targets.has(boardId)) targets.set(boardId, getPublicLinkReviewTarget(boardId));
    const target = targets.get(boardId);
    if (!target || fingerprint !== target.fingerprint) continue;
    results.push({ id, boardId, boardTitle: target.boardTitle, reason, createdAt, resolvedAt });
    if (results.length >= 100) break;
  }
  return results;
});

export const resolvePublicLinkReport = db.transaction((id: number) => {
  const report = adminStore.publicReports.get(id);
  if (!report || getPublicLinkReviewTarget(report.boardId)?.fingerprint !== report.fingerprint) return false;
  return adminStore.publicReports.resolve(id);
}).immediate;
