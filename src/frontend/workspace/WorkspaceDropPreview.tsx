import BoardItem from '../components/BoardItem';
import { SECTION_CANVAS } from '../../shared/domain/itemSections';

import type { WorkspaceView } from '../AuthenticatedWorkspace';

export function WorkspaceCrossBoardDrop({
  crossBoardDrag, overlayRef, transform, dropTargetBoardItemId, dropTargetBreadcrumbBoardId, dropTargetColumnId,
  isDraggingOverUnsorted, theme, adapt, boardAttachmentPath, interfaceScale, use24HourTime, userSettings
}: WorkspaceView['crossBoardDrop']) {
  return (
    crossBoardDrag && (
            <div
              ref={overlayRef}
              className="pointer-events-none fixed left-0 top-0 z-drag"
              style={{ transform: `translate3d(${crossBoardDrag.clientX}px, ${crossBoardDrag.clientY}px, 0)` }}
            >
              <div style={{ transform: `scale(${transform.scale || 1})`, transformOrigin: '0 0' }}>
                {crossBoardDrag.items.map((draggedItem: any) => {
                  const offset = crossBoardDrag.offsets?.[draggedItem.id];
                  const size = crossBoardDrag.itemSizes?.[draggedItem.id];
                  const offsetX = offset && Number.isFinite(offset.dx) ? offset.dx : (size?.w || 0) / 2;
                  const offsetY = offset && Number.isFinite(offset.dy) ? offset.dy : (size?.h || 0) / 2;
                  const shrink = dropTargetBoardItemId || dropTargetBreadcrumbBoardId;
                  return (
                    <div
                      key={draggedItem.id}
                      className="absolute"
                      style={{ transform: `translate3d(${-offsetX}px, ${-offsetY}px, 0)` }}
                    >
                      <div className="mila-drag-visual-inner" style={{ transformOrigin: `${offsetX}px ${offsetY}px` }}
                        data-drop={shrink ? 'shrink' : dropTargetColumnId || isDraggingOverUnsorted ? 'list' : undefined}>
                        <BoardItem
                          item={{ ...draggedItem, x: 0, y: 0, section: SECTION_CANVAS }}
                          measurementItem={{ ...draggedItem, x: 0, y: 0, section: SECTION_CANVAS }}
                          isPreview
                          theme={theme}
                          adapt={adapt}
                          childCount={crossBoardDrag.childCounts?.[draggedItem.id]}
                          childCounts={crossBoardDrag.childCounts || {}}
                          attachments={crossBoardDrag.attachments || {}}
                          attachmentBasePath={boardAttachmentPath}
                          interfaceScale={interfaceScale}
                          use24HourTime={use24HourTime}
                          tableLocale={userSettings.localization.language}
                          currencyDefault={userSettings.localization.currency}
                          titleTodoLists={userSettings.titleTodoLists === true}
                          deleteCompletedTasks={userSettings.deleteCompletedTasks === true}
                          doubleClickNotes={userSettings.doubleClickNotes === true}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )
  );
}
