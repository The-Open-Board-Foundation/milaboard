import { uiPx } from '../../lib/uiScale';
import { PreferenceRow as DesignPreferenceRow } from '@the-open-board-foundation/milaboard-design/react';

const PreferenceRow = ({ title = '', description, checked, onChange, compact = false, disabled = false }: any) => (
  <DesignPreferenceRow title={title || undefined} description={<>{description}{disabled && <span className="ml-2 font-semibold">Not available</span>}</>} checked={checked} onCheckedChange={onChange} variant="success" disabled={disabled} compact={compact} className={`${title ? 'text-ui-lg' : 'text-ui-md'} leading-[calc(18px*var(--mila-ui-scale))]`} />
);

export default function PreferencesTab({ preferences, canvasSettings, updateUserSetting, updateCanvasSetting }: any) {
  return (
      <div style={{ maxWidth: uiPx(532), paddingBottom: uiPx(12) }}>
        <h2 className="font-bold leading-none text-heading" style={{ marginBottom: uiPx(30), fontSize: uiPx(22) }}>
          Preferences
        </h2>

        <div className="grid gap-4.5">
          <PreferenceRow
            title="Prevent cards from overlapping"
            description="Automatically move nearby cards when editing causes a card to grow"
            checked={preferences.preventOverlap}
            onChange={(value: any) => updateUserSetting('preventOverlap', value)}
          />
          <PreferenceRow
            title="Enable 3D effects when dragging"
            description="Disabling will improve performance on older devices"
            checked={preferences.dragEffects3d}
            onChange={(value: any) => updateUserSetting('dragEffects3d', value)}
          />
          <PreferenceRow
            title="Show grid by default"
            description="Right click on the background to change this setting on an individual board"
            checked={canvasSettings.gridStyle !== 'none'}
            onChange={(value: any) => updateCanvasSetting('gridStyle', value ? 'dots' : 'none')}
          />
          <PreferenceRow
            title="Show template suggestions"
            description="Recommended templates will be shown every time you create a board"
            checked={preferences.templateSuggestions}
            onChange={(value: any) => updateUserSetting('templateSuggestions', value)}
          />

          <div className="pt-0.5">
            <div className="mb-2 text-ui-lg font-bold leading-[calc(18px*var(--mila-ui-scale))] text-label">Show "helpers" on cards</div>
            <div className="grid gap-1.25">
              <PreferenceRow
                description='When a note is duplicated, ask "Keep this copy in sync?"'
                checked={preferences.syncDuplicateNotes}
                onChange={(value: any) => updateUserSetting('syncDuplicateNotes', value)}
                compact
              />
              <PreferenceRow
                description='When a note becomes too long, ask "Convert to a document?"'
                checked={preferences.convertLongNotes}
                disabled
                onChange={(value: any) => updateUserSetting('convertLongNotes', value)}
                compact
              />
              <PreferenceRow
                description='When you create multiple to-do items, ask "Add a title to this list?"'
                checked={preferences.titleTodoLists}
                onChange={(value: any) => updateUserSetting('titleTodoLists', value)}
                compact
              />
              <PreferenceRow
                description='When items are checked off a to-do list, ask "Delete completed tasks?"'
                checked={preferences.deleteCompletedTasks}
                onChange={(value: any) => updateUserSetting('deleteCompletedTasks', value)}
                compact
              />
            </div>
          </div>

          <PreferenceRow
            title="Enable ink effect when drawing"
            description="Speed and pressure will affect the line thickness when you draw"
            checked={preferences.inkEffect}
            onChange={(value: any) => updateUserSetting('inkEffect', value)}
          />
          <PreferenceRow
            title="Double click/tap to create new notes"
            description="Useful for quickly creating notes on the canvas, in columns etc."
            checked={preferences.doubleClickNotes}
            onChange={(value: any) => updateUserSetting('doubleClickNotes', value)}
          />
          <PreferenceRow
            title="Show undo/redo arrows"
            description="A visual alternative to the standard ctrl+Z keyboard shortcut"
            checked={preferences.undoRedoArrows}
            onChange={(value: any) => updateUserSetting('undoRedoArrows', value)}
          />
        </div>
      </div>
    );
}
