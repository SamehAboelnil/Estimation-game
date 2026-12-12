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
      keyframes: {
        shake: {
          '0%, 100%': { translate: '0 0' },
          '20%': { translate: '-6px 0' },
          '40%': { translate: '6px 0' },
          '60%': { translate: '-4px 0' },
          '80%': { translate: '4px 0' },
        },
        beacon: {
          '0%, 100%': { boxShadow: '0 0 0 2px rgba(232,201,106,0.9), 0 0 14px 2px rgba(232,201,106,0.35)' },
          '50%': { boxShadow: '0 0 0 2px rgba(232,201,106,1), 0 0 26px 8px rgba(232,201,106,0.55)' },
        },
        rays: { to: { rotate: '360deg' } },
        rise: {
          from: { opacity: '0', translate: '0 14px' },
          to: { opacity: '1', translate: '0 0' },
        },
        dot: {
          '0%, 100%': { opacity: '0.35', scale: '0.8' },
          '50%': { opacity: '1', scale: '1' },
        },
      },
      animation: {
        shake: 'shake 0.32s cubic-bezier(.36,.07,.19,.97)',
        beacon: 'beacon 1.6s ease-in-out infinite',
        rays: 'rays 14s linear infinite',
        rise: 'rise 0.45s cubic-bezier(0.16, 1, 0.3, 1) both',
        dot: 'dot 1.2s ease-in-out infinite',
      },
      screens: {
        // A phone held sideways: short and wide (D68, AD63b). Default breakpoints stay.
        land: { raw: '(orientation: landscape) and (max-height: 520px)' },
      },
    },
  },
  plugins: [],
} satisfies Config
