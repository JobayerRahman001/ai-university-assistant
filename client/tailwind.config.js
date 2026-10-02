/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef4ff',
          100: '#dfe9ff',
          200: '#c5d6ff',
          300: '#a2baff',
          400: '#7d94fb',
          500: '#5e6ff4',
          600: '#4749e8',
          700: '#3b39cd',
          800: '#3130a5',
          900: '#2d2f82',
          950: '#1b1a4d',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px 0 rgb(16 24 40 / 0.07), 0 1px 2px -1px rgb(16 24 40 / 0.07)',
      },
    },
  },
  plugins: [],
};
