/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: ['class'],
  content: ['./src/renderer/src/**/*.{ts,tsx,js,jsx,html}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          'Inter Variable',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif'
        ],
        mono: [
          '"Cascadia Code"',
          'Consolas',
          '"Liberation Mono"',
          'monospace'
        ]
      },
      colors: {
        surface: {
          DEFAULT: 'rgb(var(--surface-default) / <alpha-value>)',
          muted: 'rgb(var(--surface-muted) / <alpha-value>)',
          sunken: 'rgb(var(--surface-sunken) / <alpha-value>)',
          inverse: 'rgb(var(--surface-inverse) / <alpha-value>)',
          shell: 'rgb(var(--surface-shell) / <alpha-value>)'
        },
        line: {
          DEFAULT: 'rgb(var(--line-default) / <alpha-value>)',
          strong: 'rgb(var(--line-strong) / <alpha-value>)',
          subtle: 'rgb(var(--line-subtle) / <alpha-value>)'
        },
        ink: {
          DEFAULT: 'rgb(var(--ink-default) / <alpha-value>)',
          soft: 'rgb(var(--ink-soft) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)'
        },
        label: 'rgb(var(--label-ink) / <alpha-value>)',
        focus: 'rgb(var(--focus-blue) / <alpha-value>)',
        disabled: {
          DEFAULT: 'rgb(var(--disabled-bg) / <alpha-value>)',
          ink: 'rgb(var(--disabled-ink) / <alpha-value>)'
        },
        brand: {
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          line: 'rgb(var(--brand-line) / <alpha-value>)',
          50: 'rgb(var(--brand-50) / <alpha-value>)',
          100: 'rgb(var(--brand-100) / <alpha-value>)',
          200: 'rgb(var(--brand-200) / <alpha-value>)',
          300: 'rgb(var(--brand-300) / <alpha-value>)',
          400: 'rgb(var(--brand-400) / <alpha-value>)',
          500: 'rgb(var(--brand-500) / <alpha-value>)',
          600: 'rgb(var(--brand-600) / <alpha-value>)',
          700: 'rgb(var(--brand-700) / <alpha-value>)',
          800: 'rgb(var(--brand-800) / <alpha-value>)'
        },
        danger: {
          DEFAULT: 'rgb(var(--danger-default) / <alpha-value>)',
          soft: 'rgb(var(--danger-soft) / <alpha-value>)',
          line: 'rgb(var(--danger-line) / <alpha-value>)',
          ink: 'rgb(var(--danger-ink) / <alpha-value>)'
        },
        success: {
          DEFAULT: 'rgb(var(--success-default) / <alpha-value>)',
          soft: 'rgb(var(--success-soft) / <alpha-value>)',
          line: 'rgb(var(--success-line) / <alpha-value>)',
          ink: 'rgb(var(--success-ink) / <alpha-value>)'
        },
        warning: {
          DEFAULT: 'rgb(var(--warning-default) / <alpha-value>)',
          soft: 'rgb(var(--warning-soft) / <alpha-value>)',
          line: 'rgb(var(--warning-line) / <alpha-value>)',
          ink: 'rgb(var(--warning-ink) / <alpha-value>)'
        },
        info: {
          DEFAULT: 'rgb(var(--info-default) / <alpha-value>)',
          soft: 'rgb(var(--info-soft) / <alpha-value>)',
          line: 'rgb(var(--info-line) / <alpha-value>)',
          ink: 'rgb(var(--info-ink) / <alpha-value>)'
        }
      },
      borderRadius: {
        card: '8px',
        btn: '6px',
        control: '6px'
      },
      boxShadow: {
        sm: '0 1px 2px rgba(0, 0, 0, 0.04)',
        card: '0 1px 2px rgba(0, 0, 0, 0.04)',
        md: '0 4px 6px -1px rgba(0, 0, 0, 0.06), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        lg: '0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -4px rgba(0, 0, 0, 0.04)',
        raised: '0 4px 6px -1px rgba(0, 0, 0, 0.06), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        pop: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
        accent: '0 4px 12px rgba(13, 148, 136, 0.3)'
      },
      ringColor: { DEFAULT: 'rgb(var(--brand-600) / <alpha-value>)' },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'pop-in': {
          from: { opacity: '0', transform: 'translateY(4px) scale(0.985)' },
          to: { opacity: '1', transform: 'translateY(0) scale(1)' }
        },
        shimmer: { '100%': { transform: 'translateX(100%)' } }
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out both',
        'pop-in': 'pop-in 180ms cubic-bezier(0.16, 1, 0.3, 1) both',
        shimmer: 'shimmer 1.6s infinite'
      }
    }
  },
  plugins: []
}
