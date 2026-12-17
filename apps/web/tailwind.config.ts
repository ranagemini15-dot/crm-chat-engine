import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        sidebar: '#0F172A',
        canvas: '#F8FAFC',
        emeraldBrand: '#059669',
      },
    },
  },
  plugins: [],
};

export default config;
