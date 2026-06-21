import React, { useState, useRef } from 'react';
import { 
  User, Download, Upload, Trash2, X, Check, Eye, HelpCircle, Palette, Sun, Moon 
} from 'lucide-react';

export default function SettingsModal({ 
  isOpen, 
  onClose, 
  userSettings, 
  onSaveUserSettings, 
  canvasSettings, 
  onSaveCanvasSettings,
  items,
  setItems,
  boardTitle,
  theme,
  onChangeTheme,
  themeMode,
  onChangeThemeMode
}) {
  const [activeTab, setActiveTab] = useState('profile');
  const [profileForm, setProfileForm] = useState({ ...userSettings });
  const [confirmClear, setConfirmClear] = useState(false);
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef(null);

  if (!isOpen) return null;

  const emojiPresets = ['👤', '✨', '🚀', '💻', '🧠', '🎨', '🍕', '🦊', '🍀', '🎭', '🔥', '⭐️', '🧙‍♂️', '🥑'];
  const gradientPresets = [
    { name: 'Sunset', value: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)' },
    { name: 'Indigo', value: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)' },
    { name: 'Emerald', value: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' },
    { name: 'Ocean', value: 'linear-gradient(135deg, #3b82f6 0%, #06b6d4 100%)' },
    { name: 'Rose', value: 'linear-gradient(135deg, #f43f5e 0%, #ec4899 100%)' },
    { name: 'Slate', value: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)' }
  ];

  const handleProfileChange = (key, value) => {
    const updated = { ...profileForm, [key]: value };
    if (key === 'name') {
      const parts = value.trim().split(/\s+/);
      const initials = parts.map(p => p[0]).join('').substring(0, 2).toUpperCase();
      updated.initials = initials || '?';
    }
    setProfileForm(updated);
    onSaveUserSettings(updated);
  };

  const handleCanvasSettingChange = (key, value) => {
    const updated = { ...canvasSettings, [key]: value };
    onSaveCanvasSettings(updated);
  };

  const handleExportJSON = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify({
      version: '1.0.0',
      boardTitle: boardTitle || 'My Board',
      items: items
    }, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `${(boardTitle || 'board').toLowerCase().replace(/\s+/g, '-')}-backup.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleExportMarkdown = () => {
    let md = `# Board: ${boardTitle || 'Home'}\n\n`;
    
    const boards = items.filter(i => i.type === 'board');
    const notes = items.filter(i => i.type === 'note');
    const drawings = items.filter(i => i.type === 'draw');
    const arrows = items.filter(i => i.type === 'arrow');

    if (boards.length > 0) {
      md += `## Sub-boards\n`;
      boards.forEach(b => {
        md += `- **${b.data.label || 'Unnamed Board'}** (Color: ${b.data.color || 'default'}, Icon: ${b.data.icon || 'default'})\n`;
      });
      md += `\n`;
    }

    if (notes.length > 0) {
      md += `## Notes\n`;
      notes.forEach((n, idx) => {
        const title = n.data.text ? n.data.text.split('\n')[0].substring(0, 50) : `Note #${idx + 1}`;
        md += `### ${title}\n${n.data.text || '*(Empty note)*'}\n\n`;
      });
    }

    if (drawings.length > 0) {
      md += `## Sketches & Drawings\n- ${drawings.length} sketch(es) on canvas\n\n`;
    }

    if (arrows.length > 0) {
      md += `## Connections & Relationships\n`;
      arrows.forEach(a => {
        const start = items.find(i => i.id === a.data.startId);
        const end = items.find(i => i.id === a.data.endId);
        if (start && end) {
          const startLabel = start.type === 'board' ? start.data.label : (start.data.text ? start.data.text.split('\n')[0].substring(0, 30) : 'Note');
          const endLabel = end.type === 'board' ? end.data.label : (end.data.text ? end.data.text.split('\n')[0].substring(0, 30) : 'Note');
          md += `- "${startLabel}" ➔ "${endLabel}"\n`;
        }
      });
    }

    const dataStr = "data:text/markdown;charset=utf-8," + encodeURIComponent(md);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `${(boardTitle || 'board').toLowerCase().replace(/\s+/g, '-')}-outline.md`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportJSON = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target.result);
        if (data && Array.isArray(data.items)) {
          setItems(data.items);
          setImportError('');
          if (fileInputRef.current) fileInputRef.current.value = '';
          alert('Board successfully imported!');
        } else {
          setImportError('Invalid format: File must contain a list of items.');
        }
      } catch (err) {
        setImportError('Failed to parse JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const handleClearBoard = () => {
    setItems([]);
    setConfirmClear(false);
    alert('Canvas cleared.');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm transition-opacity duration-300">
      {/* Modal Container */}
      <div className="bg-white dark:bg-zinc-900 w-full max-w-3xl h-[520px] rounded-2xl shadow-2xl border border-gray-200 dark:border-zinc-800 flex overflow-hidden transform transition-all duration-300 scale-100">
        
        {/* Sidebar Nav */}
        <div className="w-[200px] border-r border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950/40 p-4 flex flex-col justify-between select-none">
          <div className="space-y-1">
            <div className="px-3 py-2 text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
              Settings
            </div>
            <button 
              onClick={() => setActiveTab('profile')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                activeTab === 'profile' 
                  ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20' 
                  : 'text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800/60 hover:text-gray-900 dark:hover:text-zinc-200'
              }`}
            >
              <User size={16} />
              <span>Profile & Account</span>
            </button>
            <button 
              onClick={() => setActiveTab('appearance')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                activeTab === 'appearance' 
                  ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20' 
                  : 'text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800/60 hover:text-gray-900 dark:hover:text-zinc-200'
              }`}
            >
              <Palette size={16} />
              <span>Appearance</span>
            </button>
            <button 
              onClick={() => setActiveTab('actions')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                activeTab === 'actions' 
                  ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20' 
                  : 'text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800/60 hover:text-gray-900 dark:hover:text-zinc-200'
              }`}
            >
              <Download size={16} />
              <span>Board Actions</span>
            </button>
            <button 
              onClick={() => setActiveTab('shortcuts')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-semibold transition-colors ${
                activeTab === 'shortcuts' 
                  ? 'bg-orange-500 text-white shadow-md shadow-orange-500/20' 
                  : 'text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800/60 hover:text-gray-900 dark:hover:text-zinc-200'
              }`}
            >
              <HelpCircle size={16} />
              <span>Shortcuts</span>
            </button>
          </div>
          
          <div className="text-[10px] text-gray-400 dark:text-zinc-600 text-center font-medium">
            Milaboard v0.1.0
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 flex flex-col h-full bg-white dark:bg-zinc-900 relative">
          
          {/* Header */}
          <div className="h-14 border-b border-gray-150 dark:border-zinc-800/80 px-6 flex items-center justify-between">
            <h2 className="text-base font-bold text-gray-800 dark:text-zinc-200">
              {activeTab === 'profile' && 'Profile & Account'}
              {activeTab === 'appearance' && 'Appearance & Canvas'}
              {activeTab === 'actions' && 'Backup, Export & Import'}
              {activeTab === 'shortcuts' && 'Keyboard Shortcuts'}
            </h2>
            <button 
              onClick={onClose}
              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 text-gray-700 dark:text-zinc-300">
            
            {/* PROFILE & ACCOUNT TAB */}
            {activeTab === 'profile' && (
              <div className="space-y-6">
                {/* Live Preview Avatar */}
                <div className="flex items-center gap-5">
                  <div 
                    className="w-16 h-16 rounded-full flex items-center justify-center text-3xl font-bold text-white shadow-md border-2 border-white dark:border-zinc-800 shrink-0"
                    style={{ background: profileForm.avatarColor || 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)' }}
                  >
                    {profileForm.avatarEmoji || '✨'}
                  </div>
                  <div>
                    <h3 className="font-semibold text-gray-800 dark:text-zinc-200 text-sm">Avatar Preview</h3>
                    <p className="text-xs text-gray-400 dark:text-zinc-500">Pick an emoji and gradient background below</p>
                  </div>
                </div>

                {/* Form Inputs */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-1.5">Your Name</label>
                    <input 
                      type="text" 
                      value={profileForm.name} 
                      onChange={(e) => handleProfileChange('name', e.target.value)}
                      className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-zinc-100 outline-none focus:border-orange-400 dark:focus:border-orange-500 focus:ring-2 focus:ring-orange-100 dark:focus:ring-orange-950/30 transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-1.5">Email Address</label>
                    <input 
                      type="email" 
                      value={profileForm.email} 
                      onChange={(e) => handleProfileChange('email', e.target.value)}
                      className="w-full rounded-xl border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 py-2 text-sm text-gray-800 dark:text-zinc-100 outline-none focus:border-orange-400 dark:focus:border-orange-500 focus:ring-2 focus:ring-orange-100 dark:focus:ring-orange-950/30 transition-all"
                    />
                  </div>
                </div>

                {/* Emoji Selectors */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-2">Select Emoji Icon</label>
                  <div className="flex flex-wrap gap-2">
                    {emojiPresets.map(emoji => (
                      <button
                        key={emoji}
                        onClick={() => handleProfileChange('avatarEmoji', emoji)}
                        className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg hover:scale-110 active:scale-95 transition-all ${
                          profileForm.avatarEmoji === emoji 
                            ? 'bg-orange-100 dark:bg-orange-950/30 ring-2 ring-orange-400 border-transparent' 
                            : 'bg-gray-50 dark:bg-zinc-850 hover:bg-gray-100 dark:hover:bg-zinc-800 border border-gray-200/50 dark:border-zinc-700/50'
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Gradient Background Selector */}
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-2">Avatar Background Gradient</label>
                  <div className="flex flex-wrap gap-3">
                    {gradientPresets.map(preset => (
                      <button
                        key={preset.name}
                        onClick={() => handleProfileChange('avatarColor', preset.value)}
                        className={`w-10 h-10 rounded-full flex items-center justify-center relative hover:scale-105 active:scale-95 shadow-sm transition-all`}
                        style={{ background: preset.value }}
                        title={preset.name}
                      >
                        {profileForm.avatarColor === preset.value && (
                          <div className="absolute inset-0 flex items-center justify-center bg-black/10 rounded-full">
                            <Check size={16} className="text-white" />
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* APPEARANCE & CANVAS TAB */}
            {activeTab === 'appearance' && (
              <div className="space-y-6">
                
                {/* Theme Selector */}
                <div className="space-y-4">
                  {/* Match System Appearance Toggle */}
                  <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-zinc-950/20 rounded-2xl border border-gray-100 dark:border-zinc-800/80">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Match System Appearance</h3>
                      <p className="text-xs text-gray-400 dark:text-zinc-550 mt-0.5">Sync theme with your operating system settings</p>
                    </div>
                    
                    <label className="relative inline-flex items-center cursor-pointer select-none">
                      <input 
                        type="checkbox" 
                        checked={themeMode === 'system'} 
                        onChange={(e) => onChangeThemeMode(e.target.checked ? 'system' : theme)}
                        className="sr-only peer" 
                      />
                      <div className="w-11 h-6 bg-gray-200 dark:bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-zinc-650 peer-checked:bg-orange-500"></div>
                    </label>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-3">Application Theme Style</h3>
                    <div className={`grid grid-cols-2 gap-4 transition-all duration-300 ${themeMode === 'system' ? 'opacity-40 pointer-events-none' : ''}`}>
                      {/* Light Mode Card */}
                      <button 
                        disabled={themeMode === 'system'}
                        onClick={() => onChangeThemeMode('light')}
                        className={`h-20 rounded-2xl border flex items-center gap-4 p-4 relative overflow-hidden transition-all text-left ${
                          theme === 'light' 
                            ? 'border-orange-500 ring-2 ring-orange-500/20 bg-orange-500/[0.02]' 
                            : 'border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 hover:bg-gray-50/50 dark:hover:bg-zinc-850/50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/20 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
                          <Sun size={20} />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-gray-800 dark:text-zinc-200">Light Mode</div>
                          <div className="text-xs text-gray-400 dark:text-zinc-550">Classic bright interface</div>
                        </div>
                        {theme === 'light' && (
                          <div className="absolute top-2 right-2 w-5 h-5 bg-orange-500 rounded-full flex items-center justify-center">
                            <Check size={12} className="text-white" />
                          </div>
                        )}
                      </button>

                      {/* Dark Mode Card */}
                      <button 
                        disabled={themeMode === 'system'}
                        onClick={() => onChangeThemeMode('dark')}
                        className={`h-20 rounded-2xl border flex items-center gap-4 p-4 relative overflow-hidden transition-all text-left ${
                          theme === 'dark' 
                            ? 'border-orange-500 ring-2 ring-orange-500/20 bg-orange-500/[0.02]' 
                            : 'border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 hover:bg-gray-50/50 dark:hover:bg-zinc-850/50'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-xl bg-orange-50 dark:bg-orange-950/20 flex items-center justify-center text-orange-600 dark:text-orange-400 shrink-0">
                          <Moon size={20} />
                        </div>
                        <div>
                          <div className="font-semibold text-sm text-gray-800 dark:text-zinc-200">Dark Mode</div>
                          <div className="text-xs text-gray-400 dark:text-zinc-550">Sleek workspace appearance</div>
                        </div>
                        {theme === 'dark' && (
                          <div className="absolute top-2 right-2 w-5 h-5 bg-orange-500 rounded-full flex items-center justify-center">
                            <Check size={12} className="text-white" />
                          </div>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Snap To Grid Toggle */}
                <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-zinc-950/20 rounded-2xl border border-gray-100 dark:border-zinc-800/80">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Snap to Grid</h3>
                    <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">Automatically align cards and notes to grid units</p>
                  </div>
                  
                  {/* Custom Toggle Switch */}
                  <label className="relative inline-flex items-center cursor-pointer select-none">
                    <input 
                      type="checkbox" 
                      checked={canvasSettings.snapToGrid} 
                      onChange={(e) => handleCanvasSettingChange('snapToGrid', e.target.checked)}
                      className="sr-only peer" 
                    />
                    <div className="w-11 h-6 bg-gray-200 dark:bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-zinc-650 peer-checked:bg-orange-500"></div>
                  </label>
                </div>

                {/* Grid Size Slider */}
                <div className="p-4 bg-gray-50 dark:bg-zinc-950/20 rounded-2xl border border-gray-100 dark:border-zinc-800/80 space-y-3">
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Grid Size</h3>
                      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">Set the pixel dimensions of background grid tiles</p>
                    </div>
                    <span className="text-sm font-bold text-orange-500 dark:text-orange-400 bg-orange-50 dark:bg-orange-950/30 px-2.5 py-1 rounded-lg">
                      {canvasSettings.gridSize}px
                    </span>
                  </div>
                  <input 
                    type="range" 
                    min="12" 
                    max="64" 
                    step="4"
                    value={canvasSettings.gridSize}
                    onChange={(e) => handleCanvasSettingChange('gridSize', parseInt(e.target.value))}
                    className="w-full accent-orange-500 bg-gray-200 dark:bg-zinc-800 rounded-lg appearance-none cursor-pointer h-2"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 dark:text-zinc-600 font-semibold px-0.5">
                    <span>12px (Compact)</span>
                    <span>24px (Default)</span>
                    <span>48px</span>
                    <span>64px (Wide)</span>
                  </div>
                </div>

                {/* Grid Style Selector */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-3">Grid Background Style</h3>
                  <div className="grid grid-cols-3 gap-3">
                    {/* Dots Card */}
                    <button 
                      onClick={() => handleCanvasSettingChange('gridStyle', 'dots')}
                      className={`h-24 rounded-2xl border flex flex-col justify-between p-4 relative overflow-hidden transition-all text-left ${
                        canvasSettings.gridStyle === 'dots' 
                          ? 'border-orange-500 ring-2 ring-orange-500/20 bg-orange-500/[0.02]' 
                          : 'border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 hover:bg-gray-50/50 dark:hover:bg-zinc-850/50'
                      }`}
                    >
                      {/* Grid Background Mock */}
                      <div className="absolute inset-0 opacity-15 pointer-events-none" style={{
                        backgroundImage: 'radial-gradient(circle, #71717a 1.5px, transparent 1.5px)',
                        backgroundSize: '12px 12px'
                      }} />
                      <div className="z-10 font-semibold text-sm text-gray-800 dark:text-zinc-200">Dots</div>
                      <div className="z-10 text-xs text-gray-400 dark:text-zinc-500">Subtle dot grid (Default)</div>
                      {canvasSettings.gridStyle === 'dots' && (
                        <div className="absolute top-2 right-2 w-5 h-5 bg-orange-500 rounded-full flex items-center justify-center">
                          <Check size={12} className="text-white" />
                        </div>
                      )}
                    </button>

                    {/* Lines Card */}
                    <button 
                      onClick={() => handleCanvasSettingChange('gridStyle', 'lines')}
                      className={`h-24 rounded-2xl border flex flex-col justify-between p-4 relative overflow-hidden transition-all text-left ${
                        canvasSettings.gridStyle === 'lines' 
                          ? 'border-orange-500 ring-2 ring-orange-500/20 bg-orange-500/[0.02]' 
                          : 'border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 hover:bg-gray-50/50 dark:hover:bg-zinc-850/50'
                      }`}
                    >
                      {/* Grid Line Mock */}
                      <div className="absolute inset-0 opacity-10 pointer-events-none" style={{
                        backgroundImage: 'linear-gradient(to right, #71717a 1px, transparent 1px), linear-gradient(to bottom, #71717a 1px, transparent 1px)',
                        backgroundSize: '12px 12px'
                      }} />
                      <div className="z-10 font-semibold text-sm text-gray-800 dark:text-zinc-200">Gridlines</div>
                      <div className="z-10 text-xs text-gray-400 dark:text-zinc-500">Crossed light guidelines</div>
                      {canvasSettings.gridStyle === 'lines' && (
                        <div className="absolute top-2 right-2 w-5 h-5 bg-orange-500 rounded-full flex items-center justify-center">
                          <Check size={12} className="text-white" />
                        </div>
                      )}
                    </button>

                    {/* Blank Card */}
                    <button 
                      onClick={() => handleCanvasSettingChange('gridStyle', 'none')}
                      className={`h-24 rounded-2xl border flex flex-col justify-between p-4 relative overflow-hidden transition-all text-left ${
                        canvasSettings.gridStyle === 'none' 
                          ? 'border-orange-500 ring-2 ring-orange-500/20 bg-orange-500/[0.02]' 
                          : 'border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 hover:bg-gray-50/50 dark:hover:bg-zinc-850/50'
                      }`}
                    >
                      <div className="z-10 font-semibold text-sm text-gray-800 dark:text-zinc-200">Blank</div>
                      <div className="z-10 text-xs text-gray-400 dark:text-zinc-500">Pure clean canvas background</div>
                      {canvasSettings.gridStyle === 'none' && (
                        <div className="absolute top-2 right-2 w-5 h-5 bg-orange-500 rounded-full flex items-center justify-center">
                          <Check size={12} className="text-white" />
                        </div>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* BOARD ACTIONS TAB */}
            {activeTab === 'actions' && (
              <div className="space-y-6">
                
                {/* Export Card */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-4 bg-gray-50 dark:bg-zinc-950/20 rounded-2xl border border-gray-150 dark:border-zinc-800/80 flex flex-col justify-between h-40">
                    <div>
                      <div className="w-8 h-8 rounded-xl bg-orange-100 dark:bg-orange-950/30 flex items-center justify-center text-orange-600 dark:text-orange-400 mb-2">
                        <Download size={18} />
                      </div>
                      <h3 className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Backup Board (JSON)</h3>
                      <p className="text-xs text-gray-400 dark:text-zinc-550 mt-1">Download full items layout schema to restore or share later.</p>
                    </div>
                    <button 
                      onClick={handleExportJSON}
                      className="w-full text-center text-xs font-semibold py-2 rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-850 active:scale-98 transition-all"
                    >
                      Export Backup File
                    </button>
                  </div>

                  <div className="p-4 bg-gray-50 dark:bg-zinc-950/20 rounded-2xl border border-gray-150 dark:border-zinc-800/80 flex flex-col justify-between h-40">
                    <div>
                      <div className="w-8 h-8 rounded-xl bg-orange-100 dark:bg-orange-950/30 flex items-center justify-center text-orange-600 dark:text-orange-400 mb-2">
                        <Eye size={18} />
                      </div>
                      <h3 className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Text Outline (Markdown)</h3>
                      <p className="text-xs text-gray-400 dark:text-zinc-550 mt-1">Export a clean structural text layout showing sub-boards and notes content.</p>
                    </div>
                    <button 
                      onClick={handleExportMarkdown}
                      className="w-full text-center text-xs font-semibold py-2 rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-850 active:scale-98 transition-all"
                    >
                      Export Text Markdown
                    </button>
                  </div>
                </div>

                {/* Import Dropzone */}
                <div className="p-4 bg-gray-50 dark:bg-zinc-950/20 rounded-2xl border border-gray-150 dark:border-zinc-800/80 space-y-3">
                  <h3 className="text-sm font-semibold text-gray-800 dark:text-zinc-200">Restore Board</h3>
                  <p className="text-xs text-gray-400 dark:text-zinc-500">Upload a previously exported Milaboard JSON backup file to overwrite current workspace.</p>
                  
                  <div className="flex items-center gap-3">
                    <input 
                      type="file" 
                      accept=".json" 
                      ref={fileInputRef}
                      onChange={handleImportJSON}
                      className="hidden"
                    />
                    <button 
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-orange-500 text-white hover:bg-orange-600 active:scale-95 transition-all shadow-sm shadow-orange-500/10"
                    >
                      <Upload size={14} />
                      <span>Select Backup JSON</span>
                    </button>
                    {importError && (
                      <span className="text-xs text-red-500 dark:text-red-400 font-medium">{importError}</span>
                    )}
                  </div>
                </div>

                {/* Clear Board Danger Zone */}
                <div className="p-4 border border-red-200 dark:border-red-950 bg-red-50/20 dark:bg-red-950/10 rounded-2xl space-y-3">
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">Danger Zone</h3>
                      <p className="text-xs text-gray-450 dark:text-zinc-500 mt-0.5">Delete all content cards, lines, and drawings on this board.</p>
                    </div>
                    {!confirmClear ? (
                      <button 
                        onClick={() => setConfirmClear(true)}
                        className="px-4 py-2 text-xs font-semibold rounded-xl border border-red-200 text-red-600 dark:text-red-400 dark:border-red-900/60 hover:bg-red-50 dark:hover:bg-red-950/20 transition-all active:scale-95"
                      >
                        Clear Canvas...
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <button 
                          onClick={handleClearBoard}
                          className="px-3 py-1.5 text-xs font-bold rounded-xl bg-red-650 hover:bg-red-700 text-white transition-all shadow-md shadow-red-500/10"
                        >
                          Confirm Clear
                        </button>
                        <button 
                          onClick={() => setConfirmClear(false)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-gray-200 dark:bg-zinc-800 text-gray-700 dark:text-zinc-300 hover:bg-gray-350 transition-all"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                </div>

              </div>
            )}

            {/* KEYBOARD SHORTCUTS TAB */}
            {activeTab === 'shortcuts' && (
              <div className="space-y-4 pr-2">
                <p className="text-xs text-gray-400 dark:text-zinc-500 mb-1">Boost your productivity with quick board controls:</p>
                
                <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Delete selection</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Delete / Backspace</kbd>
                  </div>
                  
                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Copy cards</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Ctrl + C</kbd>
                  </div>

                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Paste cards</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Ctrl + V</kbd>
                  </div>

                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Duplicate card</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Alt + Drag Card</kbd>
                  </div>

                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Select multiple cards</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Shift + Click</kbd>
                  </div>

                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Zoom in / out</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Mouse Scroll</kbd>
                  </div>

                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Pan canvas</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Middle Click / Space + Drag</kbd>
                  </div>

                  <div className="flex justify-between items-center py-1.5 border-b border-gray-100 dark:border-zinc-800/80">
                    <span className="font-medium text-gray-700 dark:text-zinc-300">Spawn quick note</span>
                    <kbd className="px-2 py-1 bg-gray-100 dark:bg-zinc-800 border border-gray-200 dark:border-zinc-700 rounded-lg text-xs font-bold shadow-sm text-gray-600 dark:text-zinc-400">Double Click Canvas</kbd>
                  </div>
                </div>
              </div>
            )}

          </div>

        </div>

      </div>
    </div>
  );
}
