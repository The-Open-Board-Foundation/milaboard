import { uiPx } from '../../lib/uiScale';
import { SettingsRow, SectionDivider } from './SettingsPanelParts';
import { accentLink, sectionStyle } from './settingsPanelStyles';
import { Button, Input, Banner } from '@the-open-board-foundation/milaboard-design/react';

export default function PrivacyTab({ handleExportJSON, exportBusy, exportDisabled, exportError, onDismissExportError, fileInputRef, handleImportJSON, isReadOnly, importBusy, importStatus, importError, boardId, clearConfirmBoardId, setClearConfirmBoardId, clearBoard }: any) { return (
      <div style={{ maxWidth: uiPx(532) }}>
        <h2 className="mila-settings-heading" style={{ marginBottom: uiPx(30) }}>
          Privacy
        </h2>

        <p className="mb-5 text-ui-sm text-body">This app does not offer published-board view history, analytics preferences, profile discovery, or cookie preferences.</p>

        <div style={sectionStyle}>
          <SettingsRow label="Board backup:">
            <div>
              <Button type="button" variant="link" size="small" className={accentLink} onClick={handleExportJSON} disabled={exportBusy || exportDisabled}>{exportBusy ? 'Preparing export…' : 'Export current board JSON'}</Button>
              {exportError && <Banner className="text-ui-sm" variant="err" role="alert">{exportError} <Button type="button" variant="link" size="small" className="underline" onClick={onDismissExportError}>Dismiss</Button></Banner>}
              <p className="mt-1 text-ui-sm text-body">This backup contains this board only.</p>
            </div>
          </SettingsRow>
          <SettingsRow label="Restore board:">
            <div className="flex items-center gap-3">
              <Input ref={fileInputRef} type="file" accept=".json,.zip,application/json,application/zip" className="hidden" onChange={handleImportJSON} disabled={isReadOnly || importBusy} />
              <Button type="button" variant="link" size="small" className={accentLink} onClick={() => fileInputRef.current?.click()} disabled={isReadOnly || importBusy}>{importBusy ? 'Importing…' : 'Import JSON / ZIP'}</Button>
              {importStatus && <span className="text-ui-sm text-body">{importStatus}</span>}
              {importError && <span className="text-ui-sm text-danger">{importError}</span>}
            </div>
            <p className="mt-1 text-ui-sm text-body">Accepts Milaboard backup JSON or .milaboard.json archives (including sub-boards). Import assigns new item IDs and posts imported comments under your name.</p>
          </SettingsRow>
        </div>
        <SectionDivider />
        <div className="text-ui-lg font-bold text-label">Danger zone!</div>
        {!boardId || clearConfirmBoardId !== boardId ? (
          <Button type="button" variant="link" size="default" disabled={isReadOnly || !boardId} className="mt-6 text-ui-lg font-bold text-accent hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-50" onClick={() => setClearConfirmBoardId(boardId)}>
            Clear this board
          </Button>
        ) : (
          <div className="mt-5 flex items-center gap-4 text-ui-md">
            <Button type="button" variant="link" size="small" className={accentLink} onClick={clearBoard} disabled={isReadOnly}>Confirm clear</Button>
            <Button type="button" variant="ghost" size="small" className="font-bold text-label hover:text-heading" onClick={() => setClearConfirmBoardId(null)}>Cancel</Button>
          </div>
        )}
      </div>
    );
}
