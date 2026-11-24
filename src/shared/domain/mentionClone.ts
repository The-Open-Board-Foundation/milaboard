const isObject = (value: any) => value !== null && typeof value === 'object' && !Array.isArray(value);
const ID = /^[0-9A-Za-z_-]{1,128}$/;
export const MENTION_CLONE_OPERATION = 'mentions.clone';
const validId = (value: any) => typeof value === 'string' && ID.test(value);

export const buildMentionCloneContextMap = (source: any, target: any) => {
  const map = [{ contextType: 'item', sourceId: source.id, targetId: target.id,
    sourceThreadId: null as any, targetThreadId: null as any, sourceTaskId: null as any, targetTaskId: null as any }];
  const add = (contextType: any, sourceId: any, targetId: any, sourceThreadId: any = null, targetThreadId: any = null,
    sourceTaskId: any = null, targetTaskId: any = null) => {
    if (validId(sourceId) && validId(targetId)) map.push({
      contextType, sourceId, targetId, sourceThreadId, targetThreadId, sourceTaskId, targetTaskId
    });
  };
  const sourceTasks = source.type === 'todo' ? source.data?.tasks || [] : [];
  const targetTasks = target.type === 'todo' ? target.data?.tasks || [] : [];
  sourceTasks.forEach((task: any, index: any) => add('task', task?.id, targetTasks[index]?.id));
  const addThread = (sourceThread: any, targetThread: any) => {
    if (!sourceThread || !targetThread) return;
    (sourceThread.data?.messages || []).forEach((message: any, index: any) => add('comment', message?.id,
      targetThread.data?.messages?.[index]?.id, sourceThread.id, targetThread.id,
      sourceThread.taskId || null, targetThread.taskId || null));
  };
  if (source.type === 'comment' && target.type === 'comment') addThread(source, target);
  (source.data?.attachedComments || []).forEach((thread: any, index: any) => addThread(thread, target.data?.attachedComments?.[index]));
  return map;
};

export const validateMentionCloneOperation = (operation: any) => {
  if (!isObject(operation) || operation.type !== MENTION_CLONE_OPERATION
      || Object.keys(operation).some(key => !['type', 'boardId', 'sources'].includes(key))
      || (operation.boardId !== undefined && (typeof operation.boardId !== 'string' || !ID.test(operation.boardId)))
      || !Array.isArray(operation.sources) || operation.sources.length < 1 || operation.sources.length > 5000) {
    return 'Mention copy information is invalid.';
  }
  const targets = new Set<any>();
  for (const source of operation.sources) {
    if (!isObject(source) || Object.keys(source).some(key => !['sourceBoardId', 'sourceItemId', 'sourceContainerId', 'targetItemId', 'sourceRevision', 'contextMap'].includes(key))
        || !ID.test(source.sourceBoardId || '') || !ID.test(source.sourceItemId || '')
        || !(source.sourceContainerId === null || ID.test(source.sourceContainerId || ''))
        || !ID.test(source.targetItemId || '') || !Number.isSafeInteger(source.sourceRevision) || source.sourceRevision < 0
        || !Array.isArray(source.contextMap) || source.contextMap.length < 1 || source.contextMap.length > 5000
        || source.contextMap.some((entry: any) => !isObject(entry)
          || Object.keys(entry).length !== 7
          || Object.keys(entry).some(key => !['contextType', 'sourceId', 'targetId', 'sourceThreadId', 'targetThreadId', 'sourceTaskId', 'targetTaskId'].includes(key))
          || !['item', 'task', 'comment'].includes(entry.contextType)
          || !ID.test(entry.sourceId || '') || !ID.test(entry.targetId || '')
          || !(entry.sourceThreadId === null || ID.test(entry.sourceThreadId || ''))
          || !(entry.targetThreadId === null || ID.test(entry.targetThreadId || ''))
          || !(entry.sourceTaskId === null || ID.test(entry.sourceTaskId || ''))
          || !(entry.targetTaskId === null || ID.test(entry.targetTaskId || '')))
        || targets.has(source.targetItemId)) return 'Mention copy information is invalid.';
    targets.add(source.targetItemId);
  }
  return null;
};

export const validMentionContextMapEntries = (map: any, source: any, target: any) => {
  if (!Array.isArray(map) || source?.type !== target?.type) return [];
  const sourceContexts = buildMentionCloneContextMap(source, source);
  const targetContexts = buildMentionCloneContextMap(target, target);
  const sourceById = new Map<any, any>(sourceContexts.map(entry => [`${entry.contextType}\u0000${entry.sourceId}`, entry]));
  const targetById = new Map<any, any>(targetContexts.map(entry => [`${entry.contextType}\u0000${entry.sourceId}`, entry]));
  const ids = new Set<any>();
  const targetIdsSeen = new Set<any>();
  const valid: any[] = [];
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

const canonicalCloneValue = (value: any, taskIndexes: any, root = false): any => {
  if (Array.isArray(value)) return value.map(entry => canonicalCloneValue(entry, taskIndexes));
  if (!isObject(value)) return value;
  const output: Record<string, any> = {};
  for (const [key, entry] of Object.entries<any>(value)) {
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

export const areMentionCloneStructuresEqual = (source: any, target: any) => {
  const taskIndexes = new Map<any, any>((source?.data?.tasks || []).map((task: any, index: any) => [task?.id, index]));
  const targetTaskIndexes = new Map<any, any>((target?.data?.tasks || []).map((task: any, index: any) => [task?.id, index]));
  const canonicalSource = canonicalCloneValue(source, taskIndexes, true);
  const canonicalTarget = canonicalCloneValue(target, targetTaskIndexes, true);
  return JSON.stringify(canonicalSource) === JSON.stringify(canonicalTarget);
};
