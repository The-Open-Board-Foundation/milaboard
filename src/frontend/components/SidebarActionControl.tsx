import { ICON_SIZE } from '../lib/uiScale';

export default function SidebarActionControl({ label, Icon, active = undefined, disabled, onToggle, preserveFocus = false, menuExpanded, popupRole, buttonRef, dataLinkRename = false, dataDocumentModeToggle = false, dataAttachedCommentRequest = false, title = '' }: any) {
  return <button
    type="button"
    ref={buttonRef}
    data-note-toolbar
    {...(title ? { title } : {})}
    {...(dataLinkRename ? { 'data-link-rename': '' } : {})}
    {...(dataDocumentModeToggle ? { 'data-document-mode-toggle': '' } : {})}
    {...(dataAttachedCommentRequest ? { 'data-attached-comment-request': '' } : {})}
    aria-label={label}
    aria-pressed={active}
    aria-haspopup={popupRole ?? (menuExpanded === undefined ? undefined : 'menu')}
    aria-expanded={menuExpanded}
    disabled={disabled}
    className={`mila-link-toolbar-control flex w-full shrink-0 flex-col items-center text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-edge-focus disabled:cursor-not-allowed disabled:opacity-50 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
    onPointerDown={preserveFocus ? event => event.preventDefault() : undefined}
    onClick={onToggle}
  >
    <span className="mila-link-toolbar-control-icon mila-toolbar-icon flex items-center justify-center">
      <Icon size={ICON_SIZE.md} strokeWidth={2} aria-hidden="true" />
    </span>
    <span className="mila-link-toolbar-control-label mila-toolbar-label select-none">{label}</span>
  </button>;
}

