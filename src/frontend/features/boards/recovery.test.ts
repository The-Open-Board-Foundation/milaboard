import { expect, test } from 'bun:test';
import { BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { parseRecoveryEnvelope, pruneHistoryForFloors } from './recovery';
import { applyRecoveredNoteContent, canApplyRecoveredNote, findRecoverableNoteChanges, restoreBlockReason } from './recoveryNoteRestore';

const envelope = { version: 4, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION, boards: [], flight: null, status: 'saved', error: '', past: [], future: [] };

test('accepts an empty version 4 recovery envelope', () => {
  expect(parseRecoveryEnvelope(JSON.stringify(envelope))).toEqual({ envelope, error: null });
});

test('rejects malformed and incompatible recovery data', () => {
  expect(parseRecoveryEnvelope('{').error).toContain('JSON');
  expect(parseRecoveryEnvelope(JSON.stringify({ ...envelope, version: 3 })).error).toContain('version');
  expect(parseRecoveryEnvelope(JSON.stringify({ ...envelope, protocolVersion: BOARD_OPERATION_PROTOCOL_VERSION + 1 })).error).toContain('incompatible');
});

test('rejects endpoint tampering in saved recovery data', () => {
  expect(parseRecoveryEnvelope(JSON.stringify({ ...envelope, endpoint: 'https://attacker.example' })).error).toContain('format');
});

test('prunes history below a permanent revision floor', () => {
  const old = { boardIds: ['b'], boardRevisions: { b: 4 } };
  const current = { boardIds: ['b'], boardRevisions: { b: 5 } };
  const result = pruneHistoryForFloors([old, current], [old], new Map([['b', 5]]));
  expect(result).toEqual({ past: [current], future: [], changed: true });
});

const richText = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const note = (content: any) => ({ id: 'note1', type: 'note', x: 0, y: 0, data: { content } });
const archiveFor = (baseline: any, desired: any) => ({ baseline: [baseline], desired: [desired] });

test('restores archive content when current content is unchanged', () => {
  const baseline = note(richText('before'));
  const desired = note(richText('recovered'));
  const changes = findRecoverableNoteChanges(archiveFor(baseline, desired), [baseline]);
  expect(changes[0].state).toBe('safe');
  expect(applyRecoveredNoteContent([baseline], changes[0], 'now')[0].data.content).toEqual(desired.data.content);
});

test('marks archived content already applied and reports conflicting edits', () => {
  const baseline = note(richText('before'));
  const desired = note(richText('recovered'));
  expect(findRecoverableNoteChanges(archiveFor(baseline, desired), [desired])[0].state).toBe('already-saved');
  expect(findRecoverableNoteChanges(archiveFor(baseline, desired), [note(richText('other edit'))])[0].state).toBe('conflict');
});

test('does not apply a safe archive after the current note changes', () => {
  const baseline = note(richText('before'));
  const desired = note(richText('recovered'));
  const change = findRecoverableNoteChanges(archiveFor(baseline, desired), [baseline])[0];
  expect(canApplyRecoveredNote({ currentItems: [note(richText('newer edit'))], change })).toBe(false);
  expect(applyRecoveredNoteContent([note(richText('newer edit'))], change, 'now')).toBeNull();
});

test('blocks recovery restore for viewers and trashed boards', () => {
  const context: any = {
    actorId: 'actor', boardLoaded: true, loadedBoardKey: 'board', boardKey: 'board',
    namespace: 'shared', board: { payload: { accessRole: 'viewer' }, revision: 1 },
    canEdit: false, isReadOnly: true, boardTrashed: false,
    coordinator: { status: 'saved', hasPending: false }
  };
  expect(restoreBlockReason(context)).toContain('not currently editable');
  context.board.payload.accessRole = 'editor';
  context.canEdit = true;
  context.isReadOnly = false;
  context.boardTrashed = true;
  expect(restoreBlockReason(context)).toContain('not currently editable');
});
