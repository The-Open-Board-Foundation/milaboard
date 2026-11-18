export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      // Semantic colors backed by the --mila-* CSS variables in styles.css.
      // Light values live on :root, and dark overrides live under .dark, so these
      // utilities are automatically theme-aware without dark: prefixes.
      colors: {
        surface: 'var(--mila-surface)',
        raised: 'var(--mila-surface-raised)',
        chip: 'var(--mila-chip)',
        divider: 'var(--mila-divider)',
        heading: 'var(--mila-text-heading)',
        label: 'var(--mila-text-label)',
        body: 'var(--mila-text-body)',
        muted: 'var(--mila-text-muted)',
        icon: 'var(--mila-text-icon)',
        edge: 'var(--mila-edge)',
        'edge-hover': 'var(--mila-edge-hover)',
        'edge-focus': 'var(--mila-edge-focus)',
        'outline-strong': 'var(--mila-outline-strong)',
        input: 'var(--mila-input-bg)',
        kbd: 'var(--mila-kbd-bg)',
        'toggle-off': 'var(--mila-toggle-off)',
        'knob-off': 'var(--mila-knob-off)',
        'hover-soft': 'var(--mila-hover-soft)',
        preview: 'var(--mila-preview-bg)',
        menu: 'var(--mila-menu-bg)',
        'menu-border': 'var(--mila-menu-border)',
        'menu-hover': 'var(--mila-menu-hover)',
        'menu-text': 'var(--mila-menu-text)',
        'menu-muted': 'var(--mila-menu-muted)',
        'menu-input': 'var(--mila-menu-input)',
        accent: 'var(--mila-accent)',
        'accent-hover': 'var(--mila-accent-hover)',
        success: 'var(--mila-success)',
        danger: 'var(--mila-danger)'
      }
    }
  },
  plugins: []
};
