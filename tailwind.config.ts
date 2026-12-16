import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          50: "#f7f3eb",
          100: "#ece3d0",
          200: "#d6c5a3",
          300: "#b89f74",
          400: "#8c7258",
          500: "#68514a",
          600: "#4c394d",
          700: "#372748",
          800: "#261a3b",
          900: "#1a122e",
          950: "#110c1f",
        },
        hogwarts: {
          crimson: "#740001",
          gold: "#d4af37",
          parchment: "#f6f1e6",
          ink: "#1c1510",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-cinzel)", "Georgia", "serif"],
        mono: ["var(--font-jetbrains)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
