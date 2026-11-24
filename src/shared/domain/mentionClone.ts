const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const ID = /^[0-9A-Za-z_-]{1,128}$/;
export const MENTION_CLONE_OPERATION = 'mentions.clone';
const validId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

type CloneItem = { id?: unknown; type?: unknown; taskId?: unknown; data?: { tasks?: { id?: unknown }[]; messages?: { id?: unknown }[]; attachedComments?: CloneItem[] } };
type ContextEntry = { contextType: string; sourceId: unknown; targetId: unknown; sourceThreadId: unknown; targetThreadId: unknown; sourceTaskId: unknown; targetTaskId: unknown };

export const buildMentionCloneContextMap = (source: CloneItem, target: CloneItem) => {
  const map: ContextEntry[] = [{ contextType: 'item', sourceId: source.id, targetId: target.id,
    sourceThreadId: null, targetThreadId: null, sourceTaskId: null, targetTaskId: null }];
  const add = (contextType: string, sourceId: unknown, targetId: unknown, sourceThreadId: unknown = null, targetThreadId: unknown = null,
    sourceTaskId: unknown = null, targetTaskId: unknown = null) => {
    if (validId(sourceId) && validId(targetId)) map.push({
      contextType, sourceId, targetId, sourceThreadId, targetThreadId, sourceTaskId, targetTaskId
    });
  };
  const sourceTasks = source.type === 'todo' ? source.data?.tasks || [] : [];
  const targetTasks = target.type === 'todo' ? target.data?.tasks || [] : [];
  sourceTasks.forEach((task, index) => add('task', task?.id, targetTasks[index]?.id));
  const addThread = (sourceThread: CloneItem | undefined, targetThread: CloneItem | undefined) => {
    if (!sourceThread || !targetThread) return;
    (sourceThread.data?.messages || []).forEach((message, index) => add('comment', message?.id,
      targetThread.data?.messages?.[index]?.id, sourceThread.id, targetThread.id,
      sourceThread.taskId || null, targetThread.taskId || null));
  };
  if (source.type === 'comment' && target.type === 'comment') addThread(source, target);
  (source.data?.attachedComments || []).forEach((thread, index) => addThread(thread, target.data?.attachedComments?.[index]));
  return map;
};

export const validateMentionCloneOperation = (operation: unknown) => {
  if (!isObject(operation) || operation.type !== MENTION_CLONE_OPERATION
      || Object.keys(operation).some(key => !['type', 'boardId', 'sources'].includes(key))
      || (operation.boardId !== undefined && (typeof operation.boardId !== 'string' || !ID.test(operation.boardId)))
      || !Array.isArray(operation.sources) || operation.sources.length < 1 || operation.sources.length > 5000) {
    return 'Mention copy information is invalid.';
  }
  const targets = new Set<unknown>();
  for (const source of operation.sources) {
    if (!isObject(source) || Object.keys(source).some(key => !['sourceBoardId', 'sourceItemId', 'sourceContainerId', 'targetItemId', 'sourceRevision', 'contextMap'].includes(key))
        || !ID.test((source.sourceBoardId || '') as string) || !ID.test((source.sourceItemId || '') as string)
        || !(source.sourceContainerId === null || ID.test((source.sourceContainerId || '') as string))
        || !ID.test((source.targetItemId || '') as string) || !Number.isSafeInteger(source.sourceRevision) || (source.sourceRevision as number) < 0
        || !Array.isArray(source.contextMap) || source.contextMap.length < 1 || source.contextMap.length > 5000
        || source.contextMap.some((entry: unknown) => !isObject(entry)
          || Object.keys(entry).length !== 7
          || Object.keys(entry).some(key => !['contextType', 'sourceId', 'targetId', 'sourceThreadId', 'targetThreadId', 'sourceTaskId', 'targetTaskId'].includes(key))
          || !['item', 'task', 'comment'].includes(entry.contextType as string)
          || !ID.test((entry.sourceId || '') as string) || !ID.test((entry.targetId || '') as string)
          || !(entry.sourceThreadId === null || ID.test((entry.sourceThreadId || '') as string))
          || !(entry.targetThreadId === null || ID.test((entry.targetThreadId || '') as string))
          || !(entry.sourceTaskId === null || ID.test((entry.sourceTaskId || '') as string))
          || !(entry.targetTaskId === null || ID.test((entry.targetTaskId || '') as string)))
        || targets.has(source.targetItemId)) return 'Mention copy information is invalid.';
    targets.add(source.targetItemId);
  }
  return null;
};

export const validMentionContextMapEntries = (map: unknown, source: CloneItem, target: CloneItem) => {
  if (!Array.isArray(map) || source?.type !== target?.type) return [];
  const sourceContexts = buildMentionCloneContextMap(source, source);
  const targetContexts = buildMentionCloneContextMap(target, target);
  const sourceById = new Map(sourceContexts.map(entry => [`${entry.contextType}\u0000${entry.sourceId}`, entry]));
  const targetById = new Map(targetContexts.map(entry => [`${entry.contextType}\u0000${entry.sourceId}`, entry]));
  const ids = new Set<unknown>();
  const targetIdsSeen = new Set<unknown>();
  const valid: ContextEntry[] = [];
  for (const entry of map) {
    const key = `${entry.contextType}\u0000${entry.sourceId}`;
    const targetKey = `${entry.contextType}\u0000${entry.targetId}`;
    if (ids.has(key) || targetIdsSeen.has(targetKey)) return [];
    const sourceEntry = sourceById.get(key);
    const targetEntry = targetById.get(targetKey);
    if (!sourceEntry || !targetEntry || entry.sourceThreadId !== sourceEntry.sourceThreadId
        || entry.sourceTaskId !== sourceEntry.sourceTaskId
        || entry.targetThreadId !== targetEntry.sourceThreadId
        || entry.targetTaskId !== targetEntry.sourceTaskId) continue;
    ids.add(key);
    targetIdsSeen.add(targetKey);
    valid.push(entry);
  }
  const rootValid = valid.some(entry => entry.contextType === 'item'
    && entry.sourceId === source.id && entry.targetId === target.id);
  return rootValid ? valid : [];
};

const canonicalCloneValue = (value: unknown, taskIndexes: Map<unknown, number>, root = false): unknown => {
  if (Array.isArray(value)) return value.map(entry => canonicalCloneValue(entry, taskIndexes));
  if (!isObject(value)) return value;
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'id' || key === 'revision' || key === 'createdAt' || key === 'modifiedAt' || key === 'syncedNote' || key === 'creatorId'
        || (root && ['x', 'y', 'section'].includes(key))) continue;
    if (key === 'taskId') {
      output[key] = taskIndexes.has(entry) ? taskIndexes.get(entry) : null;
      continue;
    }
    output[key] = canonicalCloneValue(entry, taskIndexes);
  }
  return output;
};

export const areMentionCloneStructuresEqual = (source: CloneItem, target: CloneItem) => {
  const taskIndexes = new Map((source?.data?.tasks || []).map((task, index) => [task?.id, index]));
  const targetTaskIndexes = new Map((target?.data?.tasks || []).map((task, index) => [task?.id, index]));
  const canonicalSource = canonicalCloneValue(source, taskIndexes, true);
  const canonicalTarget = canonicalCloneValue(target, targetTaskIndexes, true);
  return JSON.stringify(canonicalSource) === JSON.stringify(canonicalTarget);
};
