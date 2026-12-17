import { useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { cloneBoardItems, walkBoardItemTree } from '../../../shared/domain/boardItems';
import { MAX_BOARD_REQUEST_BYTES } from '../../../shared/domain/limits';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { boardAttachmentsPath, boardOperationsPath, boardPath } from '../../../shared/api/routes';
import { uploadAttachment } from '../../../cards/file/attachmentTransport';
import { createId } from '../../../shared/id';
import type { ConvertedCommentPost } from '../../../shared/domain/milaboardArchive';

type ImportedCommentPost = ConvertedCommentPost & { threadId?: string };

function renderImportedMentionsAsText(node: ConvertedCommentPost['content']['content'][number]): typeof node {
  if (node.type === 'mention') return { type: 'text', text: `@${node.attrs?.label ?? ''}` };
  return node.content ? { ...node, content: node.content.map(renderImportedMentionsAsText) } : node;
}

function prepareBackupItems(items: any[]) {
  const cloned = cloneBoardItems(items);
  const commentPosts: ImportedCommentPost[] = [];
  for (const { item, rootItem, parentItem, kind, containerId } of walkBoardItemTree(cloned)) {
    if (item.type !== 'comment' || !Array.isArray(item.data.messages)) continue;
    const attached = kind === 'attached-comment';
    const cardId = containerId ? (attached ? parentItem?.id : item.id) : undefined;
    for (const message of item.data.messages) {
      commentPosts.push({
        itemId: rootItem.id,
        cardId,
        ...(attached ? { threadId: item.id } : {}),
        messageId: createId(),
        content: { ...message.content, content: message.content.content.map(renderImportedMentionsAsText) }
      });
    }
    item.data.messages = [];
  }
  return { items: cloned, commentPosts };
}

function postArchiveOperations(boardId: string, epoch: string, revision: number, operations: any[]) {
  return api.post(
    boardOperationsPath(false, boardId),
    {
      mutationId: `${epoch}:${crypto.randomUUID()}`,
      baseRevision: revision,
      boardRevisions: { [boardId]: revision },
      operations,
      source: 'board-archive-import'
    },
    { headers: { [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION) } }
  );
}

function importedCommentOperation(boardId: string, post: ImportedCommentPost, expectedItemRevision?: number) {
  return {
    type: 'comment.post',
    boardId,
    itemId: post.itemId,
    ...(post.cardId ? { cardId: post.cardId } : {}),
    ...(post.threadId ? { threadId: post.threadId } : {}),
    ...(expectedItemRevision === undefined ? {} : { expectedItemRevision }),
    messageId: post.messageId,
    content: post.content
  };
}

function bundledArchiveAssets(archive: any) {
  return Array.isArray(archive?.assets)
    ? archive.assets.filter((asset: any) => typeof asset?.id === 'string' && typeof asset?.archivePath === 'string')
    : [];
}

function prepareAssetUpload(asset: any, blob: Blob) {
  const mimeType = typeof asset.mimeType === 'string' && asset.mimeType ? asset.mimeType : (blob.type || 'application/octet-stream');
  const fallbackName = asset.archivePath.split('/').pop() || `${asset.id}.bin`;
  const name = typeof asset.filename === 'string' && asset.filename.trim() ? asset.filename.trim() : fallbackName;
  return { file: new File([blob], name, { type: mimeType }), mimeType };
}

export function useBoardArchiveImport({ boardId, isReadOnly, isOpen, accountEmail, accountName, setItems, flushBoard }: any) {
  const [importError, setImportError] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeImportRef = useRef<{ controller: AbortController; saving: boolean } | null>(null);
  const mountedRef = useRef(false);

  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useLayoutEffect(() => {
    return () => {
      const activeImport = activeImportRef.current;
      if (activeImport && !activeImport.saving) activeImport.controller.abort();
    };
  }, [boardId, isOpen, isReadOnly]);

  const restoreArchive = async (archiveText: string, capturedBoardId: string, attachmentIdByAssetId: Record<string, string>) => {
    const { parseBoardImport } = await import('../../components/boardBackup');
    if (activeImportRef.current?.controller.signal.aborted) return;
    const parsed = parseBoardImport(archiveText, {
      authorId: accountEmail || 'imported',
      authorName: accountName || 'Imported',
      rootBoardId: capturedBoardId,
      attachmentIdByAssetId,
    });

    // Archive items already have fresh IDs that match childBoards[].boardId.
    const { items, commentPosts } = parsed.isArchive ? parsed : prepareBackupItems(parsed.items);
    const activeImport = activeImportRef.current;
    if (!activeImport || activeImport.controller.signal.aborted) return;

    // The coordinator can start saving as soon as it accepts the items.
    if (!setItems(items, true)) throw new Error('The board is unavailable for import.');
    activeImport.saving = true;
    await flushBoard();
    if (commentPosts.length > 0) {
      const rootPayload = await api.get(boardPath(capturedBoardId), { cache: 'no-store' });
      const itemRevisions = new Map<string, number>(rootPayload.items.map((item: any) => [item.id, item.revision]));
      const operations = commentPosts.map(post => {
        const revision = itemRevisions.get(post.itemId);
        if (revision === undefined) throw new Error('An imported comment target is unavailable.');
        return importedCommentOperation(capturedBoardId, post, revision);
      });
      await postArchiveOperations(capturedBoardId, rootPayload.operationEpoch, rootPayload.revision, operations);
    }

    const totalChildren = parsed.childBoards.length;
    const importChild = async (child: (typeof parsed.childBoards)[number]) => {
      const childPayload = await api.get(boardPath(child.boardId));
      const epoch = childPayload.operationEpoch || 'import';
      let childRevision = childPayload.revision ?? 0;
      if (child.items.length > 0) {
        const operations: any[] = child.items.map((item: any, position: number) => ({
          type: 'item.create',
          boardId: child.boardId,
          itemId: item.id,
          item,
          position,
        }));
        for (const post of child.commentPosts) {
          operations.push(importedCommentOperation(child.boardId, post));
        }
        const createResponse = await postArchiveOperations(child.boardId, epoch, childRevision, operations);
        if (typeof createResponse?.revision === 'number') {
          childRevision = createResponse.revision;
        }
      }
      if (child.isTemplate) {
        await postArchiveOperations(child.boardId, epoch, childRevision, [{
          type: 'board.template',
          boardId: child.boardId,
          expectedBoardRevision: childRevision,
          isTemplate: true
        }]);
      }
    };

    let importedChildren = 0;
    for (const child of parsed.childBoards) {
      if (mountedRef.current) setImportStatus(`Importing sub-boards (${importedChildren + 1}/${totalChildren}): ${child.title}…`);
      await importChild(child);
      importedChildren += 1;
    }
    if (mountedRef.current) setImportStatus(`Imported ${parsed.boardCount} board${parsed.boardCount === 1 ? '' : 's'} (${parsed.itemCount} items).`);
  };

  const handleImportJSON = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    const capturedBoardId = boardId;
    if (!file || !isOpen || isReadOnly || !capturedBoardId || activeImportRef.current) {
      input.value = '';
      return;
    }
    const isZip = file.name.toLowerCase().endsWith('.zip')
      || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
    const maxBytes = isZip ? 200 * 1024 * 1024 : MAX_BOARD_REQUEST_BYTES;
    if (file.size > maxBytes) {
      setImportError(isZip ? 'ZIP archive must be 200 MB or smaller.' : 'Backup file must be 10 MB or smaller.');
      input.value = '';
      return;
    }

    const activeImport = { controller: new AbortController(), saving: false };
    const { signal } = activeImport.controller;
    activeImportRef.current = activeImport;
    setImportBusy(true);
    setImportError('');
    setImportStatus('Reading archive…');

    try {
      let archiveText: string;
      const attachmentIdByAssetId: Record<string, string> = {};
      if (isZip) {
        const { default: JSZip } = await import('jszip');
        if (signal.aborted) return;
        const zip = await JSZip.loadAsync(file);
        if (signal.aborted) return;
        const archiveEntry = zip.file('archive.json') || zip.file(/\.json$/i)[0];
        if (!archiveEntry) throw new Error('ZIP archive does not contain an archive.json file.');
        archiveText = await archiveEntry.async('string');
        if (signal.aborted) return;
        const bundledAssets = bundledArchiveAssets(JSON.parse(archiveText));
        const attachPath = boardAttachmentsPath(false, capturedBoardId);
        for (let i = 0; i < bundledAssets.length; i += 1) {
          if (signal.aborted) return;
          const asset = bundledAssets[i];
          const entry = zip.file(asset.archivePath);
          if (!entry) continue;
          setImportStatus(`Uploading images (${i + 1}/${bundledAssets.length})…`);
          const blob = await entry.async('blob');
          if (signal.aborted) return;
          if (blob.size === 0) continue;
          const { file: uploadFile, mimeType } = prepareAssetUpload(asset, blob);
          try {
            const uploaded = await uploadAttachment(attachPath, uploadFile, `imp_${createId()}`, undefined, signal, mimeType);
            if (uploaded?.id) attachmentIdByAssetId[asset.id] = uploaded.id;
          } catch {
            // The archive converter falls back to the external URL.
          }
        }
      } else {
        archiveText = await file.text();
      }
      if (signal.aborted) return;
      await restoreArchive(archiveText, capturedBoardId, attachmentIdByAssetId);
    } catch (error) {
      if (!mountedRef.current || signal.aborted) return;
      setImportStatus('');
      const message = error instanceof Error ? error.message : 'Could not import the board.';
      setImportError(activeImport.saving ? `The board import may be incomplete. ${message}` : message);
    } finally {
      activeImportRef.current = null;
      if (mountedRef.current) {
        if (signal.aborted) setImportStatus('');
        setImportBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  return { importError, importStatus, importBusy, fileInputRef, handleImportJSON, dismissImportError: () => setImportError('') };
}
