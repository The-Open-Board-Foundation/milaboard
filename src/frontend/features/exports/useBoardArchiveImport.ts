import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { cloneBoardItems } from '../../../shared/domain/boardItems';
import { MAX_BOARD_BACKUP_BYTES, parseBoardImport } from '../../components/boardBackup';
import { BOARD_OPERATION_PROTOCOL_HEADER, BOARD_OPERATION_PROTOCOL_VERSION } from '../../../shared/config/boardProtocol';
import { boardAttachmentsPath, boardOperationsPath, boardPath } from '../../../shared/api/routes';
import { uploadAttachment } from '../files/attachmentTransport';
import { createId } from '../../../shared/id';

export function useBoardArchiveImport({ boardId, isReadOnly, isOpen, accountEmail, accountName, setItems }: any) {
  const [importError, setImportError] = useState('');
  const [importStatus, setImportStatus] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const fileInputRef = useRef<any>(null);
  const activeBoardIdRef = useRef(boardId);
  const activeReadOnlyRef = useRef(isReadOnly);
  const activeImportRef = useRef<any>(null);
  useLayoutEffect(() => {
    activeBoardIdRef.current = boardId;
    activeReadOnlyRef.current = isReadOnly;
  }, [boardId, isReadOnly]);

  useEffect(() => {
    const abortImport = () => {
      const active = activeImportRef.current;
      if (!active) return;
      active.controller.abort();
      active.reader?.abort();
      activeImportRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    if (!isOpen) abortImport();
    return abortImport;
  }, [boardId, isOpen]);

  const runParsedBoardImport = (
    archiveText: string,
    capturedBoardId: string,
    attachmentIdByAssetId?: Record<string, string>,
    signal?: AbortSignal
  ) => {
    const parsed = parseBoardImport(archiveText, {
      authorId: accountEmail || 'imported',
      authorName: accountName || 'Imported',
      rootBoardId: capturedBoardId,
      attachmentIdByAssetId,
    });
    setImportError('');
    setImportStatus('');

    if (!parsed.isArchive) {
      setItems?.(cloneBoardItems(parsed.items, 0));
      return;
    }

    // Archive items already have fresh IDs that match childBoards[].boardId.
    setItems?.(parsed.items);

    if (parsed.childBoards.length === 0 && parsed.commentPosts.length === 0) {
      setImportStatus(`Imported 1 board (${parsed.itemCount} items).`);
      return;
    }

    void (async () => {
      setImportBusy(true);
      try {
        const ensureActive = () => {
          if (signal?.aborted || activeBoardIdRef.current !== capturedBoardId || activeReadOnlyRef.current) {
            throw new DOMException('Import was cancelled.', 'AbortError');
          }
        };
        if (parsed.commentPosts.length > 0 && capturedBoardId) {
          const commentItemIds = new Set(parsed.commentPosts.map(post => post.itemId));
          const deadline = Date.now() + 10_000;
          let rootPayload: any = null;
          while (Date.now() < deadline) {
            ensureActive();
            try {
              const candidate = await api.get(boardPath(capturedBoardId), { signal });
              const existingIds = new Set((candidate?.items || []).map((item: any) => item.id));
              if ([...commentItemIds].every(id => existingIds.has(id))) {
                rootPayload = candidate;
                break;
              }
            } catch { /* wait for sync */ }
            await new Promise(resolve => setTimeout(resolve, 150));
          }
          if (rootPayload) {
            const rootEpoch = rootPayload.operationEpoch || 'import';
            const rootRev = rootPayload.revision ?? 0;
            await api.post(
              boardOperationsPath(false, capturedBoardId),
              {
                mutationId: `${rootEpoch}:${crypto.randomUUID()}`,
                baseRevision: rootRev,
                boardRevisions: { [capturedBoardId]: rootRev },
                operations: parsed.commentPosts.map(post => ({
                  type: 'comment.post',
                  boardId: capturedBoardId,
                  itemId: post.itemId,
                  ...(post.cardId ? { cardId: post.cardId } : {}),
                  messageId: post.messageId,
                  content: post.content,
                })),
              },
              {
                headers: {
                  [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
                }, signal,
              }
            );
          }
        }

        const totalChildren = parsed.childBoards.length;
        const waitForChildBoard = async (childBoardId: string) => {
          const deadline = Date.now() + 10_000;
          while (Date.now() < deadline) {
            ensureActive();
            try {
              return await api.get(boardPath(childBoardId), { signal });
            } catch {
              await new Promise(resolve => setTimeout(resolve, 150));
            }
          }
          throw new Error(`Timed out waiting for sub-board ${childBoardId} to be created.`);
        };

        let importedChildren = 0;
        for (const child of parsed.childBoards) {
          ensureActive();
          setImportStatus(`Importing sub-boards (${importedChildren + 1}/${totalChildren}): ${child.title}…`);
          const childPayload = await waitForChildBoard(child.boardId);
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
              operations.push({
                type: 'comment.post',
                boardId: child.boardId,
                itemId: post.itemId,
                ...(post.cardId ? { cardId: post.cardId } : {}),
                messageId: post.messageId,
                content: post.content,
              });
            }
            const createResponse = await api.post(
              boardOperationsPath(false, child.boardId),
              {
                mutationId: `${epoch}:${crypto.randomUUID()}`,
                baseRevision: childRevision,
                boardRevisions: { [child.boardId]: childRevision },
                operations,
              },
              {
                headers: {
                  [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
                }, signal,
              }
            );
            if (typeof createResponse?.revision === 'number') {
              childRevision = createResponse.revision;
            }
          }
          if (child.isTemplate) {
            await api.post(
              boardOperationsPath(false, child.boardId),
              {
                mutationId: `${epoch}:${crypto.randomUUID()}`,
                baseRevision: childRevision,
                boardRevisions: { [child.boardId]: childRevision },
                operations: [
                  {
                    type: 'board.template',
                    boardId: child.boardId,
                    expectedBoardRevision: childRevision,
                    isTemplate: true,
                  },
                ],
              },
              {
                headers: {
                  [BOARD_OPERATION_PROTOCOL_HEADER]: String(BOARD_OPERATION_PROTOCOL_VERSION),
                }, signal,
              }
            );
          }
          importedChildren += 1;
        }
        setImportStatus(`Imported ${parsed.boardCount} boards (${parsed.itemCount} items).`);
      } catch (childError: any) {
        if (signal?.aborted || childError?.name === 'AbortError') return;
        setImportStatus('');
        setImportError(childError?.message || 'Could not import all sub-boards.');
      } finally {
        setImportBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    })();
  };

  const handleImportJSON = (event: any) => {
    const file: File | undefined = event.target.files?.[0];
    const capturedBoardId = boardId;
    if (!file || isReadOnly || !capturedBoardId) { event.target.value = ''; return; }
    const isZip = file.name.toLowerCase().endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed';
    const maxBytes = isZip ? 200 * 1024 * 1024 : MAX_BOARD_BACKUP_BYTES;
    if (file.size > maxBytes) {
      setImportError(isZip ? 'ZIP archive must be 200 MB or smaller.' : 'Backup file must be 10 MB or smaller.');
      event.target.value = '';
      return;
    }

    if (isZip) {
      activeImportRef.current?.controller.abort();
      activeImportRef.current?.reader?.abort();
      const controller = new AbortController();
      const activeImport = { controller, reader: null as FileReader | null, boardId: capturedBoardId };
      activeImportRef.current = activeImport;
      void (async () => {
        setImportBusy(true);
        setImportError('');
        setImportStatus('Reading archive…');
        try {
          const { default: JSZip } = await import('jszip');
          if (controller.signal.aborted) return;
          const zip = await JSZip.loadAsync(file);
          if (controller.signal.aborted) return;
          const archiveEntry = zip.file('archive.json') || zip.file(/\.json$/i)[0];
          if (!archiveEntry) {
            throw new Error('ZIP archive does not contain an archive.json file.');
          }
          const archiveText = await archiveEntry.async('string');
          if (controller.signal.aborted) return;
          const rawArchive = JSON.parse(archiveText);
          const bundledAssets = Array.isArray(rawArchive?.assets)
            ? rawArchive.assets.filter((asset: any) => typeof asset?.id === 'string' && typeof asset?.archivePath === 'string')
            : [];

          const attachmentIdByAssetId: Record<string, string> = {};
          const attachPath = boardAttachmentsPath(false, capturedBoardId);
          for (let i = 0; i < bundledAssets.length; i += 1) {
            if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeReadOnlyRef.current) return;
            const asset = bundledAssets[i];
            const entry = zip.file(asset.archivePath);
            if (!entry) continue;
            setImportStatus(`Uploading images (${i + 1}/${bundledAssets.length})…`);
            const blob = await entry.async('blob');
            if (controller.signal.aborted) return;
            if (blob.size === 0) continue;
            const mimeType = typeof asset.mimeType === 'string' && asset.mimeType ? asset.mimeType : (blob.type || 'application/octet-stream');
            const fallbackName = asset.archivePath.split('/').pop() || `${asset.id}.bin`;
            const filename = typeof asset.filename === 'string' && asset.filename.trim() ? asset.filename.trim() : fallbackName;
            const uploadFile = new File([blob], filename, { type: mimeType });
            try {
              const uploaded = await uploadAttachment(attachPath, uploadFile, `imp_${createId()}`, undefined, controller.signal, mimeType);
              if (uploaded?.id) {
                attachmentIdByAssetId[asset.id] = uploaded.id;
              }
            } catch {
              // Skip failed image uploads; archive converter falls back to external URL.
            }
          }

          if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeReadOnlyRef.current) return;
          setImportBusy(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          runParsedBoardImport(archiveText, capturedBoardId, attachmentIdByAssetId, controller.signal);
        } catch (err: any) {
          if (controller.signal.aborted) return;
          setImportStatus('');
          setImportError(err?.message || 'Could not import ZIP archive.');
          setImportBusy(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      })();
      return;
    }

    const reader = new FileReader();
    activeImportRef.current?.controller.abort();
    activeImportRef.current?.reader?.abort();
    const controller = new AbortController();
    activeImportRef.current = { controller, reader, boardId: capturedBoardId };
    reader.onload = (readerEvent) => {
      if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeImportRef.current?.reader !== reader) { if (fileInputRef.current) fileInputRef.current.value = ''; return; }
      activeImportRef.current = null;
      if (activeReadOnlyRef.current) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      try {
        const result = readerEvent.target?.result;
        runParsedBoardImport(typeof result === 'string' ? result : '', capturedBoardId, undefined, controller.signal);
      } catch (error: any) {
        setImportStatus('');
        setImportError(error.message || 'Could not read that JSON file.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      if (controller.signal.aborted || activeBoardIdRef.current !== capturedBoardId || activeImportRef.current?.reader !== reader) { if (fileInputRef.current) fileInputRef.current.value = ''; return; }
      activeImportRef.current = null;
      if (activeReadOnlyRef.current) {
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
      setImportError('Could not read that JSON file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  return { importError, importStatus, importBusy, fileInputRef, handleImportJSON };
}
