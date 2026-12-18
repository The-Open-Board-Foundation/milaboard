import { updateGitCardItem } from '../../shared/domain/gitCardItems';
import { MAX_ITEM_DATA_BYTES } from '../../shared/domain/limits';
import { isValidGitCardData } from '../../shared/domain/gitCard';
import type { GitHubLinkPreview } from '../../shared/domain/gitCard';
import { applyLinkPreviewMetadata, normalizeLinkPreviewResult } from '../../cards/link/linkPreviewMetadata';
import { useMemo } from 'react';
import { SECTION_CANVAS } from '../../shared/domain/itemSections';
import { api } from '../lib/api';
import { toolRegistry } from '../tools/registry';
import { createId } from '../../shared/id';
import { refreshGitBatchPath } from '../../shared/api/routes';

interface WorkspaceGitHubOptions {
  githubCanEdit: any;
  allItems: any;
  setAllItems: (updater: any, imported?: boolean) => any;
  stateRef: React.RefObject<any>;
  coordinatorBoardKey: string;
  itemPresentationActorIdentity: string | null;
  boardRef: React.RefObject<any>;
  authState: any;
  getItemDimensions: (item: any, fallbackSize?: number) => { width: any; height: any; };
}

export function useWorkspaceGitHub({
  githubCanEdit, allItems, setAllItems, stateRef, coordinatorBoardKey, itemPresentationActorIdentity, boardRef,
  authState, getItemDimensions
}: WorkspaceGitHubOptions) {
  const githubRefreshUrls = useMemo(() => {
    const urls = new Set<string>();
    if (githubCanEdit) {
      for (const item of allItems) {
        updateGitCardItem(item, (_git, url) => {
          if (urls.size < 15) urls.add(url);
          return undefined;
        }, true);
        if (urls.size === 15) break;
      }
    }
    return [...urls];
  }, [allItems, githubCanEdit]);

  const refreshBoardGitHub = async () => {
    const { results, failed } = await api.post(refreshGitBatchPath, { urls: githubRefreshUrls });
    const requested = new Set(githubRefreshUrls);
    const refreshed = new Set<string>();
    const accepted = setAllItems((previous: any[]) => {
      const current = stateRef.current;
      if (!current?.boardLoaded || !current.canWriteBoardItems || current.isReadOnly
        || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey
        || current.actorIdentity !== itemPresentationActorIdentity) return previous;

      const encoder = new TextEncoder();
      return previous.map(item => {
        const itemUrls = new Set<string>();
        const updated = updateGitCardItem(item, (stored, url) => {
          const git = requested.has(url) ? results?.[url] : undefined;
          if (!isValidGitCardData(git) || Date.parse(stored.syncedAt) > Date.parse(git.syncedAt)) return;
          itemUrls.add(url);
          return git;
        }, true);
        if (updated === item || encoder.encode(JSON.stringify(updated.data)).byteLength > MAX_ITEM_DATA_BYTES) return item;
        for (const url of itemUrls) refreshed.add(url);
        return updated;
      });
    });
    if (accepted === false || stateRef.current?.boardKey !== coordinatorBoardKey
      || stateRef.current?.actorIdentity !== itemPresentationActorIdentity) throw new Error('The board is unavailable.');
    return { refreshed: refreshed.size, failed };
  };

  const addGitHubItems = (previews: GitHubLinkPreview[], columnTitle?: string) => {
    const current = stateRef.current;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || !current?.boardLoaded || current.isReadOnly || current.actorId !== authState?.userId
      || current.boardKey !== coordinatorBoardKey || current.loadedBoardKey !== coordinatorBoardKey) return 0;

    const createdAt = Date.now();
    const cards = previews.slice(0, 25).map(preview => ({
      id: createId(),
      type: 'link' as const,
      data: {
        ...applyLinkPreviewMetadata(toolRegistry.link.getInitialData(), normalizeLinkPreviewResult(preview)),
        createdAt
      }
    }));
    if (!cards.length) return 0;
    const item = columnTitle === undefined ? cards[0] : {
      id: createId(),
      type: 'column' as const,
      data: { ...toolRegistry.column.getInitialData(), title: columnTitle, createdAt, cards }
    };
    if (item.type === 'column') {
      const encoder = new TextEncoder();
      while (cards.length && encoder.encode(JSON.stringify(item.data)).byteLength > MAX_ITEM_DATA_BYTES) cards.pop();
    }
    if (!cards.length) return 0;
    const camera = current.transform;
    const dimensions = getItemDimensions(item);
    const x = (rect.width / 2 - camera.x) / camera.scale - dimensions.width / 2;
    const y = (rect.height / 2 - camera.y) / camera.scale - dimensions.height / 2;
    const added = setAllItems((previous: any) => [...previous, {
      ...item, section: SECTION_CANVAS, x: current.snapToGrid(x), y: current.snapToGrid(y)
    }]);
    return added === false ? 0 : cards.length;
  };

  return {
    githubRefreshUrls, refreshBoardGitHub, addGitHubItems
  };
}
