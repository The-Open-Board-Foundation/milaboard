import { MAX_CLONE_SUBTREE_DEPTH } from '../../shared/domain/limits.js';
import { normalizeSearchQuery, normalizeSearchText } from '../../shared/domain/search.js';
import { db } from '../database/connection.js';
import { resolveBoardForUser } from './access.service.js';
import { searchPeople } from '../search/search.service.js';

const MAX_ROSTER_ROWS = 1000;
const MAX_RESULTS = 50;
const ROLE_RANK = { viewer: 1, editor: 2, owner: 3 };
const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };

const sortPeople = (a, b) =>
  a.firstName.localeCompare(b.firstName) || (a.lastName || '').localeCompare(b.lastName || '') || a.userId.localeCompare(b.userId);

const matchesQuery = (person, terms) => {
  const name = normalizeSearchText(`${person.firstName} ${person.lastName || ''}`);
  return terms.every(term => name.includes(term));
};

const addParticipant = (map, person, role) => {
  const previous = map.get(person.userId);
  if (!previous || (ROLE_RANK[role] || 0) > (ROLE_RANK[previous.role] || 0)) {
    map.set(person.userId, { ...person, role, canMention: true });
  }
};

function getBoardLineage(boardId, ownerId) {
  const lineage = [];
  const visited = new Set();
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

function participantRows(userId, lineage, query) {
  const participants = new Map();
  let rosterHasMore = false;
  const owner = db.query('SELECT id AS userId, first_name AS firstName, last_name AS lastName FROM users WHERE id = ?').get(lineage[0].owner_user_id);
  if (owner && matchesQuery(owner, query.terms)) addParticipant(participants, owner, 'owner');

  const boardIds = lineage.filter(board => board.kind === 'board').map(board => board.id);
  if (boardIds.length) {
    const placeholders = boardIds.map(() => '?').join(',');
    const rows = db.query(`SELECT u.id AS userId, u.first_name AS firstName, u.last_name AS lastName, m.role
      FROM board_members m JOIN users u ON u.id = m.user_id
      WHERE m.board_id IN (${placeholders}) AND m.revoked_at IS NULL
      ORDER BY u.first_name COLLATE NOCASE, u.last_name COLLATE NOCASE, u.id, m.role LIMIT ?`)
      .all(...boardIds, MAX_ROSTER_ROWS + 1);
    rosterHasMore = rows.length > MAX_ROSTER_ROWS;
    for (const row of rows.slice(0, MAX_ROSTER_ROWS)) {
      if (matchesQuery(row, query.terms)) addParticipant(participants, row, row.role);
    }
  }

  // searchPeople returns at most 50 contacts. Check those IDs against the full
  // bounded lineage so a large roster cannot classify an active participant as
  // an outside contact merely because the roster query reached its cap.
  const contacts = searchPeople(userId, { q: query.normalized });
  const absentContacts = contacts.people.filter(person => !participants.has(person.userId));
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
  for (const person of contacts.people) {
    if (!participants.has(person.userId)) people.push({ ...person, canMention: false });
  }
  return { people, rosterHasMore, contactsHasMore: contacts.hasMore };
}

export const getMentionCandidates = (userId, requestedBoardId, rawQuery = '') => {
  const query = normalizeSearchQuery(rawQuery);
  if (query.error) fail(query.error, 400);

  const access = resolveBoardForUser(userId, requestedBoardId);
  if (!access || access.trashed) fail('This board is not available.', 404);
  if (access.containerMode === 'column') fail('This board does not support mentions.', 409);

  const lineage = getBoardLineage(access.boardId, access.ownerId);
  const { people, rosterHasMore, contactsHasMore } = participantRows(userId, lineage, query);
  people.sort((a, b) => Number(b.canMention) - Number(a.canMention) || sortPeople(a, b));
  return {
    people: people.slice(0, MAX_RESULTS).map(({ userId: id, firstName, lastName, canMention }) => ({
      userId: id,
      firstName,
      lastName,
      canMention
    })),
    hasMore: people.length > MAX_RESULTS || rosterHasMore || contactsHasMore
  };
};
