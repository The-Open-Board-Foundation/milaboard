import { uiPx } from '../../lib/uiScale';
import { Toggle, SettingsRow, SectionDivider, accentLink, sectionStyle } from './SettingsPanelParts';

export default function PrivacyTab({ privacy, updateUserSetting, handleExportJSON, exportBusy, exportDisabled, exportError, onDismissExportError, fileInputRef, handleImportJSON, isReadOnly, importBusy, importStatus, importError, boardId, clearConfirmBoardId, setClearConfirmBoardId, clearBoard }: any) { return (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>
          Privacy
        </h2>

        <div className="flex items-start justify-between gap-8">
          <div className="min-w-0">
            <div className="text-ui-lg font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">Save viewing history <span className="text-xs font-normal">Not available</span></div>
            <div className="mt-2 text-ui-md leading-[calc(18px*var(--mila-ui-scale))] text-body">
              Let the owners of published boards see when you've viewed them
            </div>
          </div>
          <div className="shrink-0 pt-0.5">
            <Toggle
              disabled
              checked={privacy.saveViewingHistory}
              onChange={(value: any) => updateUserSetting('saveViewingHistory', value)}
              variant="green"
            />
          </div>
        </div>

        <div className="h-px bg-divider" style={{ margin: `${uiPx(33)} 0 ${uiPx(31)}` }} />

        <button
          type="button"
          disabled
          aria-disabled="true"
          title="Not available"
          className="mb-7.75 text-ui-lg font-bold text-accent hover:text-accent-hover"
        >
          Modify cookie settings... <span className="ml-1 text-xs font-normal">Not available</span>
        </button>

        <div style={sectionStyle}>
          <SettingsRow label="Analytics (Not available):">
            <Toggle disabled checked={privacy.analytics} onChange={(value: any) => updateUserSetting('analytics', value)} />
          </SettingsRow>
          <SettingsRow label="Discoverable (Not available):">
            <Toggle disabled checked={privacy.discoverable} onChange={(value: any) => updateUserSetting('discoverable', value)} />
          </SettingsRow>
          <SettingsRow label="Board backup:">
            <div>
              <button className={accentLink} onClick={handleExportJSON} disabled={exportBusy || exportDisabled}>{exportBusy ? 'Preparing export…' : 'Export current board JSON'}</button>
              {exportError && <span className="text-ui-sm text-danger" role="alert">{exportError} <button type="button" className="underline" onClick={onDismissExportError}>Dismiss</button></span>}
              <p className="mt-1 text-ui-sm text-body">This backup contains this board only.</p>
            </div>
          </SettingsRow>
          <SettingsRow label="Restore board:">
            <div className="flex items-center gap-3">
              <input ref={fileInputRef} type="file" accept=".json,.zip,application/json,application/zip" className="hidden" onChange={handleImportJSON} disabled={isReadOnly || importBusy} />
              <button className={accentLink} onClick={() => fileInputRef.current?.click()} disabled={isReadOnly || importBusy}>{importBusy ? 'Importing…' : 'Import JSON / ZIP'}</button>
              {importStatus && <span className="text-ui-sm text-body">{importStatus}</span>}
              {importError && <span className="text-ui-sm text-danger">{importError}</span>}
            </div>
            <p className="mt-1 text-ui-sm text-body">Accepts Milaboard backup JSON or .milaboard.json archives (including sub-boards). Imported item IDs are replaced.</p>
          </SettingsRow>
        </div>
        <SectionDivider />
        <div className="text-ui-lg font-bold text-label">Danger zone!</div>
        {!boardId || clearConfirmBoardId !== boardId ? (
          <button disabled={isReadOnly || !boardId} className="mt-6 text-ui-lg font-bold text-accent hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setClearConfirmBoardId(boardId)}>
            Clear this board
          </button>
        ) : (
          <div className="mt-5 flex items-center gap-4 text-ui-md">
            <button className={accentLink} onClick={clearBoard} disabled={isReadOnly}>Confirm clear</button>
            <button className="font-bold text-label hover:text-heading" onClick={() => setClearConfirmBoardId(null)}>Cancel</button>
          </div>
        )}
      </div>
    );
}
