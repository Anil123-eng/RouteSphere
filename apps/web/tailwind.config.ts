import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef6ff',
          100: '#d9eaff',
          200: '#bcdbff',
          300: '#8ec4ff',
          400: '#59a3ff',
          500: '#327dff',
          600: '#1a5df5',
          700: '#1648e1',
          800: '#183cb6',
          900: '#1a378f',
        },
        navy: {
          50: '#f3f4f8',
          100: '#e7ebf2',
          200: '#cfd6e6',
          300: '#a7b2c9',
          400: '#7f8eaa',
          500: '#5b6b82',
          600: '#3d4a5f',
          700: '#2d384e',
          800: '#222c3e',
          900: '#17202d',
        },
        teal: {
          50: '#f0fdfa',
          100: '#ccfbf1',
          200: '#99f6e4',
          300: '#5eead4',
          400: '#2dd4bf',
          500: '#14b8a6',
          600: '#0d9488',
          700: '#0f766e',
          800: '#115e59',
          900: '#134e4a',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
