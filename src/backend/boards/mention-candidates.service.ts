import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits';
import { normalizeSearchQuery, normalizeSearchText } from '../../shared/domain/search';
import { db } from '../database/connection';
import { resolveBoardForUser } from './access.service';
import { countSharedAccessibleBoards, searchPeople } from '../search/search.service';

const MAX_ROSTER_ROWS = 1000;
const MAX_RESULTS = 5;
const ROLE_RANK: Record<string, any> = { viewer: 1, editor: 2, owner: 3 };
const fail = (message: any, status: any) => { throw Object.assign(new Error(message), { status }); };

const sortPeople = (a: any, b: any) =>
  a.firstName.localeCompare(b.firstName) || (a.lastName || '').localeCompare(b.lastName || '') || a.userId.localeCompare(b.userId);

const matchesQuery = (person: any, terms: any) => {
  const name = normalizeSearchText(`${person.firstName} ${person.lastName || ''}`);
  return terms.every((term: any) => name.includes(term));
};

const matchScore = (value: any, query: any, weight: any) => {
  const index = normalizeSearchText(value).indexOf(query);
  return index < 0 ? 0 : index === 0 ? 3 * weight : weight;
};

const mentionNameScore = (person: any, query: any) => Math.max(
  matchScore(person.firstName, query, 5),
  matchScore(person.lastName || '', query, 5),
  matchScore(`${person.firstName} ${person.lastName || ''}`, query, 2)
);

const getEmailMatchScores = (candidateIds: any, query: any) => {
  const scores = new Map<any, any>();
  const ids = [...new Set<any>(candidateIds)].filter(id => typeof id === 'string' && id.length > 0);
  if (!query.normalized || ids.length === 0) return scores;

  for (let offset = 0; offset < ids.length; offset += 500) {
    const batch = ids.slice(offset, offset + 500);
    const placeholders = batch.map(() => '?').join(',');
    const rows = db.query(`SELECT id AS userId, email FROM users WHERE id IN (${placeholders})`).all(...batch);
    for (const row of rows) {
      const score = matchScore(row.email, query.normalized, 1);
      if (score > 0) scores.set(row.userId, score);
    }
  }
  return scores;
};

const addParticipant = (map: any, person: any, role: any) => {
  const previous = map.get(person.userId);
  if (!previous || (ROLE_RANK[role] || 0) > (ROLE_RANK[previous.role] || 0)) {
    map.set(person.userId, { ...person, role, canMention: true });
  }
};

function getBoardLineage(boardId: any, ownerId: any) {
  const lineage: any[] = [];
  const visited = new Set<any>();
  let currentId = boardId;
  while (currentId) {
    if (visited.has(currentId) || lineage.length > MAX_CLONE_SUBTREE_DEPTH) {
      fail('This board is not available.', 404);
    }
    visited.add(currentId);
    const board = db.query('SELECT id, parent_board_id, owner_user_id, kind FROM boards_v2 WHERE id = ?').get(currentId);
    if (!board || board.owner_user_id !== ownerId) fail('This board is not available.', 404);
    lineage.push(board);
    currentId = board.parent_board_id;
  }
  return lineage;
}

function participantRows(userId: any, lineage: any, query: any) {
  const lineageParticipants = new Map<any, any>();
  let rosterHasMore = false;
  const owner = db.query('SELECT id AS userId, first_name AS firstName, last_name AS lastName FROM users WHERE id = ?').get(lineage[0].owner_user_id);
  if (owner) addParticipant(lineageParticipants, owner, 'owner');

  const boardIds = lineage.filter((board: any) => board.kind === 'board').map((board: any) => board.id);
  if (boardIds.length) {
    const placeholders = boardIds.map(() => '?').join(',');
    const rows = db.query(`SELECT u.id AS userId, u.first_name AS firstName, u.last_name AS lastName, m.role
      FROM board_members m JOIN users u ON u.id = m.user_id
      WHERE m.board_id IN (${placeholders}) AND m.revoked_at IS NULL
      ORDER BY u.first_name COLLATE NOCASE, u.last_name COLLATE NOCASE, u.id, m.role LIMIT ?`)
      .all(...boardIds, MAX_ROSTER_ROWS + 1);
    rosterHasMore = rows.length > MAX_ROSTER_ROWS;
    for (const row of rows.slice(0, MAX_ROSTER_ROWS)) {
      addParticipant(lineageParticipants, row, row.role);
    }
  }

  // Keep name search behavior unchanged. Email checks use only this result and
  // the same first 50 workspace contacts exposed by an empty people query.
  const nameContacts = searchPeople(userId, { q: query.normalized });
  const workspaceContacts = query.normalized
    ? searchPeople(userId, { q: '' })
    : nameContacts;
  const contactById = new Map<any, any>(nameContacts.people.map(person => [person.userId, person]));
  workspaceContacts.people.forEach(person => {
    if (!contactById.has(person.userId)) contactById.set(person.userId, person);
  });
  const emailMatchScores = getEmailMatchScores([
    ...lineageParticipants.keys(), ...contactById.keys()
  ], query);
  const participants = new Map<any, any>([...lineageParticipants.values()]
    .filter(person => matchesQuery(person, query.terms) || emailMatchScores.has(person.userId))
    .map(person => [person.userId, person]));
  const contactCandidates = new Map<any, any>(nameContacts.people.map(person => [person.userId, person]));
  workspaceContacts.people.forEach(person => {
    if (emailMatchScores.has(person.userId)) contactCandidates.set(person.userId, person);
  });

  // Check contact IDs against the full bounded lineage so a member beyond the
  // roster read limit is not classified as an outside contact.
  const absentContacts = [...contactCandidates.values()].filter(person => !participants.has(person.userId));
  if (absentContacts.length && boardIds.length) {
    const boardPlaceholders = boardIds.map(() => '?').join(',');
    const userPlaceholders = absentContacts.map(() => '?').join(',');
    const rows = db.query(`SELECT u.id AS userId, u.first_name AS firstName, u.last_name AS lastName, m.role
      FROM board_members m JOIN users u ON u.id = m.user_id
      WHERE m.board_id IN (${boardPlaceholders}) AND m.user_id IN (${userPlaceholders}) AND m.revoked_at IS NULL
      ORDER BY u.id, m.role`).all(...boardIds, ...absentContacts.map(person => person.userId));
    for (const row of rows) addParticipant(participants, row, row.role);
  }

  const people = [...participants.values()];
  for (const person of contactCandidates.values()) {
    if (!participants.has(person.userId)) people.push({ ...person, canMention: false });
  }
  return {
    people,
    emailMatchScores,
    rosterHasMore,
    contactsHasMore: nameContacts.hasMore || workspaceContacts.hasMore
  };
}

export const getMentionCandidates = (userId: any, requestedBoardId: any, rawQuery = '') => {
  const query = normalizeSearchQuery(rawQuery);
  if (query.error) fail(query.error, 400);

  const access: any = resolveBoardForUser(userId, requestedBoardId);
  if (!access || access.trashed) fail('This board is not available.', 404);
  if (access.containerMode === 'column') fail('This board does not support mentions.', 409);

  const lineage = getBoardLineage(access.boardId, access.ownerId);
  const { people, emailMatchScores, rosterHasMore, contactsHasMore } = participantRows(userId, lineage, query);
  const sharedBoardCounts = query.normalized
    ? new Map<any, any>()
    : countSharedAccessibleBoards(userId, people.map(person => person.userId));
  people.sort((a, b) => {
    if (query.normalized) {
      const rawScoreA = Math.max(mentionNameScore(a, query.normalized), emailMatchScores.get(a.userId) || 0);
      const rawScoreB = Math.max(mentionNameScore(b, query.normalized), emailMatchScores.get(b.userId) || 0);
      const scoreA = rawScoreA + (rawScoreA > 0 && a.canMention ? 20 : 0);
      const scoreB = rawScoreB + (rawScoreB > 0 && b.canMention ? 20 : 0);
      if (scoreA !== scoreB) return scoreB - scoreA;
      return Number(b.canMention) - Number(a.canMention) || sortPeople(a, b);
    }
    if (a.canMention !== b.canMention) return Number(b.canMention) - Number(a.canMention);
    const sharedCountDifference = (sharedBoardCounts.get(b.userId) || 0) - (sharedBoardCounts.get(a.userId) || 0);
    return sharedCountDifference || sortPeople(a, b);
  });
  return {
    people: people.slice(0, MAX_RESULTS).map(({ userId: id, firstName, lastName, canMention }: any) => ({
      userId: id,
      firstName,
      lastName,
      canMention
    })),
    hasMore: people.length > MAX_RESULTS || rosterHasMore || contactsHasMore
  };
};
