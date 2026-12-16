import { uiPx } from '../../lib/uiScale';
import { Toggle, SettingsRow, SectionDivider } from './SettingsPanelParts';
import { accentLink, sectionStyle } from './settingsPanelStyles';
import { Button, Divider, Input, Banner } from '@the-open-board-foundation/milaboard-design/react';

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

        <Divider style={{ margin: `${uiPx(33)} 0 ${uiPx(31)}` }} />

        <Button type="button" variant="link" size="default"
          disabled
          aria-disabled="true"
          title="Not available"
          className="mb-7.75 text-ui-lg font-bold text-accent hover:text-accent-hover"
        >
          Modify cookie settings... <span className="ml-1 text-xs font-normal">Not available</span>
        </Button>

        <div style={sectionStyle}>
          <SettingsRow label="Analytics (Not available):">
            <Toggle disabled checked={privacy.analytics} onChange={(value: any) => updateUserSetting('analytics', value)} />
          </SettingsRow>
          <SettingsRow label="Discoverable (Not available):">
            <Toggle disabled checked={privacy.discoverable} onChange={(value: any) => updateUserSetting('discoverable', value)} />
          </SettingsRow>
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
            <p className="mt-1 text-ui-sm text-body">Accepts Milaboard backup JSON or .milaboard.json archives (including sub-boards). Imported item IDs are replaced.</p>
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
