import type { Config } from 'tailwindcss'

/** Visual-system tokens (docs/estimation-ux-spec 2.1). The same values live in `:root` in index.css. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        felt: '#1E5535',
        'felt-deep': '#0F2A1A',
        'felt-edge': '#09170E',
        ink: '#0A120D',
        obsidian: '#0D110E',
        panel: '#151C17',
        'panel-2': '#1B241E',
        line: '#243329',
        gold: '#E8C96A',
        'gold-muted': '#C9A84C',
        'gold-dark': '#8C6F27',
        ruby: '#C0392B',
        ivory: '#F7F5EE',
        chalk: '#F5F3EC',
        sage: '#B5C2B9',
        mist: '#A2AEA6',
        win: '#4EBA6F',
        loss: '#FF6B6B',
      },
      fontFamily: {
        display: ['"Playfair Display Variable"', 'Georgia', 'serif'],
        num: ['"Outfit Variable"', '"DM Sans Variable"', 'sans-serif'],
        body: ['"DM Sans Variable"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'ui-monospace', 'monospace'],
      },
      screens: {
        // A phone held sideways: short and wide (D68, AD63b). Default breakpoints stay.
        land: { raw: '(orientation: landscape) and (max-height: 520px)' },
      },
    },
  },
  plugins: [],
} satisfies Config
