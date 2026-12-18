import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        sidebar: '#FFFFFF',
        canvas: '#F8FAFC',
        emeraldBrand: '#059669',
        primaryBrand: '#2563EB',
      },
    },
  },
  plugins: [],
};

export default config;
