import type { Config } from "tailwindcss";

// GCOS 设计 Tokens —— 严格对齐官方 GCOS Design System v2 品牌色板
// 品牌主色 #8b6cff（紫罗兰），中性 ink 深灰骨架，语义色独立；
// 金额涨用红、跌用绿（中国习惯）。
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#0a0a0d",
          soft: "#15151c",
          muted: "#22222c",
          line: "#2c2c38",
        },
        brand: {
          50: "#f4f1ff",
          100: "#ebe5ff",
          200: "#dcd3ff",
          300: "#c7b8ff",
          400: "#a994ff",
          500: "#8b6cff",
          600: "#6d4df6",
          700: "#5b3fd6",
          800: "#4d36b8",
          900: "#382686",
        },
        surface: {
          canvas: "#F7F8FA",
          card: "#FFFFFF",
          line: "#E8EAF0",
        },
        up: "#f2646e", // 涨/正向强调（遵循中国习惯：红涨）
        down: "#2dd4a8", // 跌/负向
        warn: "#f5b544",
        info: "#5b8cff",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)",
        pop: "0 10px 30px rgba(16,24,40,.12)",
      },
      borderRadius: {
        xl: "14px",
        "2xl": "18px",
      },
      keyframes: {
        shimmer: {
          "100%": { transform: "translateX(100%)" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        shimmer: "shimmer 1.6s infinite",
        "fade-in": "fade-in .25s ease-out",
      },
    },
  },
  plugins: [],
};

export default config;
