/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./views/**/*.ejs', './public/js/**/*.js'],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['Vazir', 'Tahoma', 'sans-serif'],
      },
      colors: {
        base: {
          950: '#0a0b0f',
          900: '#12141a',
          800: '#1a1d26',
          700: '#242832',
          600: '#333846',
          500: '#4a5162',
        },
        accent: {
          300: '#ffe083',
          400: '#ffd23f',
          500: '#f5c518',
          600: '#d4a017',
          700: '#a67c00',
        },
      },
      borderRadius: {
        xl2: '1.1rem',
      },
      boxShadow: {
        card: '0 4px 24px -4px rgba(0,0,0,.45)',
        glow: '0 0 22px -2px rgba(245,197,24,.4)',
      },
      keyframes: {
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        popIn: {
          '0%': { opacity: '0', transform: 'scale(.96)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        msgIn: {
          '0%': { opacity: '0', transform: 'translateY(8px) scale(.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        fadeUp: 'fadeUp .4s ease both',
        popIn: 'popIn .2s ease both',
        msgIn: 'msgIn .25s ease both',
      },
    },
  },
  plugins: [],
};
