/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        canvas: 'rgb(var(--th-canvas) / <alpha-value>)',
        chrome: 'rgb(var(--th-chrome) / <alpha-value>)',
        surface: 'rgb(var(--th-surface) / <alpha-value>)',
        elevated: 'rgb(var(--th-elevated) / <alpha-value>)',
        line: 'rgb(var(--th-border) / <alpha-value>)',
        'line-strong': 'rgb(var(--th-border-strong) / <alpha-value>)',
        ink: 'rgb(var(--th-fg) / <alpha-value>)',
        'ink-secondary': 'rgb(var(--th-fg-secondary) / <alpha-value>)',
        'ink-muted': 'rgb(var(--th-fg-muted) / <alpha-value>)',
        'ink-subtle': 'rgb(var(--th-fg-subtle) / <alpha-value>)',
        accent: {
          50: 'rgb(var(--th-accent-50) / <alpha-value>)',
          100: 'rgb(var(--th-accent-100) / <alpha-value>)',
          200: 'rgb(var(--th-accent-200) / <alpha-value>)',
          300: 'rgb(var(--th-accent-300) / <alpha-value>)',
          400: 'rgb(var(--th-accent-400) / <alpha-value>)',
          500: 'rgb(var(--th-accent-500) / <alpha-value>)',
          600: 'rgb(var(--th-accent-600) / <alpha-value>)',
          700: 'rgb(var(--th-accent-700) / <alpha-value>)',
          800: 'rgb(var(--th-accent-800) / <alpha-value>)',
          900: 'rgb(var(--th-accent-900) / <alpha-value>)',
          950: 'rgb(var(--th-accent-950) / <alpha-value>)',
        },
        brand: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
          950: '#1e1b4b',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"Segoe UI"',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
      },
      padding: {
        'safe-top': 'env(safe-area-inset-top)',
        'safe-bottom': 'env(safe-area-inset-bottom)',
        'safe-left': 'env(safe-area-inset-left)',
        'safe-right': 'env(safe-area-inset-right)',
      },
      margin: {
        'safe-top': 'env(safe-area-inset-top)',
        'safe-bottom': 'env(safe-area-inset-bottom)',
      }
    },
  },
  plugins: [],
}
