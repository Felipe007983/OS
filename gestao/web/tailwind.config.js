/** @type {import('tailwindcss').Config} */

// Paleta da marca Alliança Safety (a mesma do site institucional)
const ink = {
  50: '#EEF0F7',
  100: '#DADDEC',
  200: '#B9BDD6',
  300: '#9095B8',
  400: '#676C97',
  500: '#4A4F7C',
  600: '#363A68',
  700: '#2A2D57',
  800: '#1E2040',
  900: '#15172E',
  950: '#0E1024',
};

export default {
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
    // O módulo de estoque usa CSS próprio (estoque.css), sem classes do Tailwind
    '!./src/modules/estoque/**',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Archivo', 'Inter', 'ui-sans-serif', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px 0 rgb(15 23 42 / 0.04), 0 1px 3px 0 rgb(15 23 42 / 0.05)',
        lift: '0 10px 30px -12px rgb(30 32 64 / 0.25)',
      },
      colors: {
        ink,
        // "brand" é o nome usado nas telas de OS: aponta para a mesma paleta
        brand: ink,
        signal: '#FCEE14',
        accent: {
          yellow: '#FCEE14',
          red: '#E41E26',
        },
      },
    },
  },
  plugins: [],
}
