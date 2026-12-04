import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        primary: {
          DEFAULT: 'var(--primary)',
          hover: 'var(--primary-hover)',
          foreground: 'var(--primary-foreground)',
          soft: 'var(--primary-soft)',
        },
        brand: 'var(--brand)',
        accent: 'var(--accent)',
        ring: 'var(--ring)',
        navy: {
          900: 'var(--navy-900)',
          800: 'var(--navy-800)',
          700: 'var(--navy-700)',
        },
        sidebar: {
          DEFAULT: 'var(--sidebar-bg)',
          fg: 'var(--sidebar-fg)',
          hover: 'var(--sidebar-hover-bg)',
          active: 'var(--sidebar-active-bg)',
          activeFg: 'var(--sidebar-active-fg)',
          indicator: 'var(--sidebar-indicator)',
          activeIcon: 'var(--sidebar-active-icon)',
        },
        topbar: {
          DEFAULT: 'var(--topbar-bg)',
          icon: 'var(--topbar-icon)',
        },
        badge: {
          DEFAULT: 'var(--badge-bg)',
          fg: 'var(--badge-fg)',
        },
        bg: {
          DEFAULT: 'var(--background)',
          surface: 'var(--surface)',
          elevated: 'var(--surface)',
          muted: 'var(--surface-2)',
        },
        text: {
          DEFAULT: 'var(--foreground)',
          secondary: 'var(--foreground-secondary)',
          muted: 'var(--muted-foreground)',
        },
        border: {
          DEFAULT: 'var(--border)',
          strong: 'var(--border-strong)',
        },
        success: {
          DEFAULT: 'var(--success)',
          fg: 'var(--success-fg)',
          soft: 'var(--success-soft)',
        },
        warning: {
          DEFAULT: 'var(--warning)',
          fg: 'var(--warning-fg)',
          soft: 'var(--warning-soft)',
        },
        danger: {
          DEFAULT: 'var(--danger)',
          fg: 'var(--danger-fg)',
          soft: 'var(--danger-soft)',
        },
        info: {
          DEFAULT: 'var(--info)',
          fg: 'var(--info-fg)',
          soft: 'var(--info-soft)',
        },
      },
      borderRadius: {
        card: '14px',
        control: '10px',
      },
      boxShadow: {
        soft: '0 2px 12px -2px rgba(15, 23, 42, 0.06), 0 1px 4px -1px rgba(15, 23, 42, 0.04)',
        elevated: '0 10px 30px -6px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(15, 23, 42, 0.08)',
      },
    },
  },
  plugins: [],
} satisfies Config;
