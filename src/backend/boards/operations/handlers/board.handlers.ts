export function createBoardHandlers({ MAX_CLONE_SUBTREE_BOARDS, MAX_CLONE_SUBTREE_DATA_BYTES, MAX_CLONE_SUBTREE_DEPTH, MAX_CLONE_SUBTREE_ITEMS, boardItemPlacements, canonicalItemContent, cloneBoardSubtrees, containerMode, createId, entityIdPattern, fail, getBoardAccess, indexGraph, inspectBoardSubtrees, integer, object, storedContainerTitle, walkBoardItemTree }: any) {

function validateBoardCloneEntry(entry: any, seenNewIds: Set<any>) {
  if (!object(entry) || typeof entry.sourceBoardId !== 'string' || typeof entry.newBoardId !== 'string'
      || !entry.sourceBoardId || entry.sourceBoardId.length > 128 || !entry.newBoardId || entry.newBoardId.length > 128
      || seenNewIds.has(entry.newBoardId)) {
    fail('Invalid or duplicate board clone source.', 400);
  }
}

function validateBoardCloneDestination(ctx: any, destination: any) {
  if (!ctx.touched.has(destination)) fail('A destination board must be edited in this batch before cloning.', 409);
  const target = ctx.boards.get(destination);
  const targetAccess = target && getBoardAccess(ctx.actor, target.id);
  if (!target || target.owner_user_id && target.owner_user_id !== ctx.owner || !targetAccess
      || targetAccess.ownerId !== ctx.owner || !['owner', 'editor'].includes(targetAccess.role) || targetAccess.readOnly) {
    fail('You cannot add a copied board to this destination.', 403);
  }
}

function getBoardCloneSource(ctx: any, entry: any, uniqueSources: Map<any, any>) {
  let source = uniqueSources.get(entry.sourceBoardId);
  if (!source) {
    const sourceBoard = ctx.beforeBoards.get(entry.sourceBoardId);
    const access = sourceBoard && getBoardAccess(ctx.actor, sourceBoard.id);
    if (!sourceBoard || sourceBoard.kind !== 'board'
        || !access || access.ownerId !== ctx.owner || access.readOnly || access.trashed) {
      fail('A source board is not available for copying.', 403);
    }
    source = { sourceBoardId: entry.sourceBoardId };
    uniqueSources.set(entry.sourceBoardId, source);
  }
  return source;
}

function prepareBoardCloneSources(ctx: any, op: any) {
  const requestedSources: any[] = [];
  const uniqueSources = new Map<any, any>();
  const seenNewIds = new Set<any>();
  const beforeIndex = ctx.beforeGraphIndex ||= indexGraph(ctx.before);
  const newPlacements = boardItemPlacements(ctx.items);
  for (const entry of op.sources) {
    validateBoardCloneEntry(entry, seenNewIds);
    seenNewIds.add(entry.newBoardId);
    if (ctx.beforeBoards.has(entry.newBoardId) || beforeIndex.has(entry.newBoardId)) fail('A new board ID is already in use.', 409);
    const placements = newPlacements.get(entry.newBoardId) || [];
    if (placements.length !== 1 || placements[0].item.type !== 'board' || beforeIndex.has(entry.newBoardId)) {
      fail('Create each new board card before cloning its contents.', 400);
    }
    validateBoardCloneDestination(ctx, placements[0].boardId);
    const source = getBoardCloneSource(ctx, entry, uniqueSources);
    requestedSources.push({ ...source, newBoardId: entry.newBoardId });
  }
  return { requestedSources, uniqueSources, seenNewIds, newPlacements };
}

function validateCloneGroupLimits(occurrenceCounts: Map<any, any>, uniqueSources: Map<any, any>, rootById: Map<any, any>) {
  const totalCounts = { boards: 0, items: 0, dataBytes: 0, maxDepth: 0 };
  for (const [sourceBoardId, occurrences] of occurrenceCounts) {
    const source = uniqueSources.get(sourceBoardId);
    const root = rootById.get(source.sourceBoardId);
    if (!root) fail('A selected source board is missing from the inspected graph.');
    totalCounts.boards += root.counts.boards * occurrences;
    totalCounts.items += root.counts.items * occurrences;
    totalCounts.dataBytes += root.counts.dataBytes * occurrences;
    totalCounts.maxDepth = Math.max(totalCounts.maxDepth, root.counts.maxDepth);
  }
  if (totalCounts.boards > MAX_CLONE_SUBTREE_BOARDS || totalCounts.items > MAX_CLONE_SUBTREE_ITEMS
      || totalCounts.dataBytes > MAX_CLONE_SUBTREE_DATA_BYTES || totalCounts.maxDepth > MAX_CLONE_SUBTREE_DEPTH) {
    fail('The selected copies exceed the board subtree limits.', 413);
  }
}

function groupBoardCloneSources(traversal: any, requestedSources: any[], uniqueSources: Map<any, any>) {
  const rootById = new Map<any, any>(traversal.roots.map((root: any) => [root.boardId, root]));
  const occurrenceCounts = new Map<any, any>();
  const groups: any[] = [];
  for (const source of requestedSources) {
    const occurrence = occurrenceCounts.get(source.sourceBoardId) || 0;
    occurrenceCounts.set(source.sourceBoardId, occurrence + 1);
    groups[occurrence] ||= [];
    groups[occurrence].push(source);
  }
  validateCloneGroupLimits(occurrenceCounts, uniqueSources, rootById);
  return groups;
}

function recordClonedMentions(ctx: any, groupIds: any[], sourceToNewItems: Map<any, any>) {
  for (const sourceBoardId of groupIds) for (const sourceItem of ctx.before.get(sourceBoardId) || []) {
    for (const entry of walkBoardItemTree([sourceItem])) {
      const sourceItemId = entry.item?.id;
      const targetItemId = sourceToNewItems.get(sourceItemId);
      if (typeof sourceItemId !== 'string' || typeof targetItemId !== 'string' || !entry.item?.type) continue;
      ctx.trustedCloneMentionSources.set(targetItemId, {
        snapshot: canonicalItemContent(structuredClone(entry.item)), sourceToNewIds: sourceToNewItems
      });
    }
  }
}

function installClonedBoard(ctx: any, boardId: any, board: any, items: Map<any, any>) {
  ctx.boards.set(boardId, board);
  ctx.items.set(boardId, items.get(boardId).map(canonicalItemContent));
  ctx.writableBoards.add(boardId);
  ctx.writableItems.add(boardId);
  ctx.touched.add(boardId);
}

function installClonedGroup(ctx: any, cloned: any, newPlacements: Map<any, any>, destinationBoardBySourceBoard: Map<any, any>) {
  for (const [sourceBoardId, clonedBoardId] of cloned.sourceToNewBoards) {
    const destinationBoardId = destinationBoardBySourceBoard.get(sourceBoardId);
    if (!destinationBoardId) fail('A copied board has no valid destination.');
    ctx.trustedCloneAccessBoards.set(clonedBoardId, destinationBoardId);
  }
  for (const [boardId, board] of cloned.boards) {
    if (ctx.boards.has(boardId) || ctx.items.has(boardId)) fail('A generated board ID is already in use.', 409);
    const placement = newPlacements.get(boardId)?.[0];
    if (placement) {
      board.parentBoardId = placement.boardId;
      board.title = storedContainerTitle(placement.item.data?.label);
    }
    installClonedBoard(ctx, boardId, board, cloned.items);
  }
  for (const boardId of cloned.createdBoardIds) ctx.createdBoardIds.add(boardId);
  for (const [id, snapshot] of cloned.trustedItemSnapshots) ctx.trustedCloneSnapshots.set(id, canonicalItemContent(snapshot));
}

function getCloneDestinationBoards(groupTraversal: any, rootMapping: Map<any, any>, requestedSources: any[], newPlacements: Map<any, any>) {
  const destinationBoardBySourceBoard = new Map<any, any>();
  for (const root of groupTraversal.roots) {
    const clonedRootId = rootMapping.get(root.boardId);
    const rootPlacement = requestedSources.find(source => source.sourceBoardId === root.boardId
      && source.newBoardId === clonedRootId);
    const destinationBoardId = rootPlacement && newPlacements.get(rootPlacement.newBoardId)?.[0]?.boardId;
    if (!destinationBoardId) fail('A copied board has no valid destination.');
    for (const sourceBoardId of root.boardIds) destinationBoardBySourceBoard.set(sourceBoardId, destinationBoardId);
  }
  return destinationBoardBySourceBoard;
}

function applyBoardClone(ctx: any, op: any) {
  if (!Array.isArray(op.sources) || !op.sources.length || op.sources.length > MAX_CLONE_SUBTREE_BOARDS
      || !object(op.sourceRevisions) || Object.keys(op.sourceRevisions).length > MAX_CLONE_SUBTREE_BOARDS
      || Object.values<any>(op.sourceRevisions).some(revision => !integer(revision))) {
    fail('Invalid board clone request.', 400);
  }
  const { requestedSources, uniqueSources, seenNewIds, newPlacements } = prepareBoardCloneSources(ctx, op);
  const traversal = inspectBoardSubtrees({
    rootBoardIds: [...uniqueSources.values()].map(source => source.sourceBoardId),
    boards: ctx.beforeBoards,
    itemsByBoard: ctx.before,
    readAccess: (boardId: any) => getBoardAccess(ctx.actor, boardId)
  });
  const revisionKeys = Object.keys(op.sourceRevisions);
  if (revisionKeys.length !== traversal.sourceRevisions.size
      || [...traversal.sourceRevisions].some(([stableId, revision]) => !Object.hasOwn(op.sourceRevisions, stableId)
        || op.sourceRevisions[stableId] !== revision)) {
    fail('A source board changed after the copy list was prepared.', 409);
  }
  const groups = groupBoardCloneSources(traversal, requestedSources, uniqueSources);
  let fallbackBoardMapping = new Map<any, any>();
  for (const group of groups) {
    const rootIds = new Set<any>(group.map((source: any) => source.sourceBoardId));
    const groupRoots = traversal.roots.filter((root: any) => rootIds.has(root.boardId));
    const groupIds = groupRoots.flatMap((root: any) => root.boardIds);
    const groupTraversal = {
      roots: groupRoots,
      boardIds: groupIds,
      sourceRevisions: new Map<any, any>(groupIds.map((boardId: any) => {
        const sourceBoardId = ctx.beforeBoards.get(boardId)?.id;
        return [sourceBoardId, traversal.sourceRevisions.get(sourceBoardId)];
      })),
      counts: groupRoots.reduce((total: any, root: any) => ({
        boards: total.boards + root.counts.boards,
        items: total.items + root.counts.items,
        dataBytes: total.dataBytes + root.counts.dataBytes,
        maxDepth: Math.max(total.maxDepth, root.counts.maxDepth)
      }), { boards: 0, items: 0, dataBytes: 0, maxDepth: 0 })
    };
    const rootMapping = new Map<any, any>(group.map((source: any) => [source.sourceBoardId, source.newBoardId]));
    const destinationBoardBySourceBoard = getCloneDestinationBoards(groupTraversal, rootMapping, requestedSources, newPlacements);
    const assigneeAccessCache = new Map<any, any>();
    const cloned = cloneBoardSubtrees({
      traversal: groupTraversal,
      rootMapping,
      boards: ctx.beforeBoards,
      itemsByBoard: ctx.before,
      fallbackBoardMapping,
      filterTaskAssignees: (assigneeIds: any, sourceBoardId: any) => {
        const destinationBoardId = destinationBoardBySourceBoard.get(sourceBoardId);
        if (!destinationBoardId || !Array.isArray(assigneeIds)) return [];
        return assigneeIds.filter(userId => {
          const key = `${destinationBoardId}\u0000${userId}`;
          if (!assigneeAccessCache.has(key)) assigneeAccessCache.set(key, getBoardAccess(userId, destinationBoardId));
          const access = assigneeAccessCache.get(key);
          return Boolean(access && access.ownerId === ctx.owner && !access.trashed);
        });
      },
      freshId: () => {
        let id;
        do { id = createId(); } while (seenNewIds.has(id));
        return id;
      }
    });
    installClonedGroup(ctx, cloned, newPlacements, destinationBoardBySourceBoard);
    // Keep the authorized source snapshot and regenerated entity IDs on the
    // server. The client clone request does not supply trusted mention counts.
    recordClonedMentions(ctx, groupIds, cloned.sourceToNewItems);
    if (fallbackBoardMapping.size === 0) fallbackBoardMapping = cloned.sourceToNewBoards;
  }
  ctx.cloneSourceBoardIds = [...traversal.sourceRevisions.keys()];
}

function assertLiveOwnedBoardChain(ctx: any, boardId: any) {
  const placements = boardItemPlacements(ctx.before);
  const visited = new Set<any>();
  let current = ctx.beforeBoards.get(boardId);
  while (current) {
    if (visited.has(current.id) || current.owner_user_id !== ctx.owner || current.trashed_at) {
      fail('The template is not available.', 403);
    }
    visited.add(current.id);
    if (current.kind === 'home') {
      if (current.parentBoardId !== null) fail('The template is not available.', 403);
      return;
    }
    if (current.kind !== 'board' || !current.parentBoardId) fail('The template is not available.', 403);
    const parent = ctx.beforeBoards.get(current.parentBoardId);
    const found = placements.get(current.id) || [];
    if (!parent || found.length !== 1 || found[0].boardId !== parent.id) {
      fail('The template is not available.', 403);
    }
    current = parent;
  }
  fail('The template is not available.', 403);
}

function validateTemplateRequest(op: any) {
  if (Object.keys(op).some(key => !['type', 'templateBoardId', 'sourceRevisions'].includes(key))
      || typeof op.templateBoardId !== 'string' || !entityIdPattern.test(op.templateBoardId)
      || !object(op.sourceRevisions) || !Object.keys(op.sourceRevisions).length
      || Object.keys(op.sourceRevisions).length > MAX_CLONE_SUBTREE_BOARDS
      || Object.entries<any>(op.sourceRevisions).some(([id, revision]) => !entityIdPattern.test(id) || !integer(revision))) {
    fail('Invalid template application.', 400);
  }
}

function requireTemplateDestination(ctx: any, op: any, destinationId: any) {
  const destination = ctx.boards.get(destinationId);
  const destinationAccess = destination && getBoardAccess(ctx.actor, destinationId);
  if (!destination || destination.kind !== 'board' || containerMode(destination) !== 'board'
      || destination.is_template || destination.trashed_at || !destinationAccess
      || destinationAccess.ownerId !== ctx.owner || destinationAccess.role !== 'owner'
      || destinationAccess.readOnly || destinationAccess.trashed) {
    fail('A custom template can only be applied to an active owner board.', 403);
  }
  if (op.templateBoardId === destinationId || (ctx.before.get(destinationId) || []).length !== 0) {
    fail('A custom template can only be applied to an empty board.', 409);
  }
  return destination;
}

function requireTemplateSource(ctx: any, op: any) {
  const template = ctx.beforeBoards.get(op.templateBoardId);
  const sourceAccess = template && getBoardAccess(ctx.actor, template.id);
  if (!template || template.kind !== 'board' || template.is_template !== 1
      || containerMode(template) !== 'board' || template.trashed_at || !sourceAccess
      || sourceAccess.ownerId !== ctx.owner || sourceAccess.role !== 'owner'
      || sourceAccess.readOnly || sourceAccess.trashed) {
    fail('The selected custom template is not available.', 403);
  }
  assertLiveOwnedBoardChain(ctx, template.id);
  return template;
}

function installClonedTemplateBoards(ctx: any, cloned: any, destinationId: any) {
  for (const [boardId, board] of cloned.boards) {
    if (boardId === destinationId) continue;
    if (ctx.boards.has(boardId) || ctx.items.has(boardId)) fail('A generated board ID is already in use.', 409);
    installClonedBoard(ctx, boardId, board, cloned.items);
    ctx.createdBoardIds.add(boardId);
    ctx.trustedCloneAccessBoards.set(boardId, destinationId);
  }
  for (const [id, snapshot] of cloned.trustedItemSnapshots) {
    ctx.trustedCloneSnapshots.set(id, canonicalItemContent(snapshot));
  }
}

function applyBoardTemplate(ctx: any, op: any) {
  if (ctx.shared || ctx.actor !== ctx.owner) fail('Only the board owner can apply a custom template.', 403);
  validateTemplateRequest(op);
  const destinationId = ctx.root;
  const destination = requireTemplateDestination(ctx, op, destinationId);
  const template = requireTemplateSource(ctx, op);
  const traversal = inspectBoardSubtrees({
    rootBoardIds: [template.id],
    boards: ctx.beforeBoards,
    itemsByBoard: ctx.before,
    readAccess: (id: any) => {
      const access = getBoardAccess(ctx.actor, id);
      return Boolean(access && access.ownerId === ctx.owner && access.role === 'owner'
        && !access.readOnly && !access.trashed);
    }
  });
  const revisionEntries = Object.entries<any>(op.sourceRevisions);
  if (revisionEntries.length !== traversal.sourceRevisions.size
      || [...traversal.sourceRevisions].some(([id, revision]) => op.sourceRevisions[id] !== revision)) {
    fail('The custom template changed. Reload the template list and try again.', 409);
  }

  const cloned = cloneBoardSubtrees({
    traversal,
    rootMapping: new Map<any, any>([[template.id, destinationId]]),
    allowExistingRootIds: new Set<any>([destinationId]),
    boards: ctx.beforeBoards,
    itemsByBoard: ctx.before,
    filterTaskAssignees: (assigneeIds: any) => Array.isArray(assigneeIds)
      ? assigneeIds.filter(userId => {
        const access = getBoardAccess(userId, destinationId);
        return Boolean(access && access.ownerId === ctx.owner && !access.trashed);
      }) : [],
    freshId: () => createId()
  });
  const clonedRoot = cloned.boards.get(destinationId);
  if (!clonedRoot || !Array.isArray(cloned.items.get(destinationId))) fail('The custom template could not be copied.');

  destination.background_json = clonedRoot.background_json;
  destination.default_color_palette_json = clonedRoot.default_color_palette_json ?? null;
  ctx.items.set(destinationId, cloned.items.get(destinationId).map(canonicalItemContent));
  ctx.writableItems.add(destinationId);
  ctx.touched.add(destinationId);
  installClonedTemplateBoards(ctx, cloned, destinationId);
  recordClonedMentions(ctx, traversal.boardIds, cloned.sourceToNewItems);
  ctx.cloneSourceBoardIds = [...traversal.sourceRevisions.keys()];
}
return { applyBoardClone, applyBoardTemplate };
}
