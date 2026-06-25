import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans:  ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "ui-serif", "Georgia", "serif"],
        mono:  ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        border:      "var(--border)",
        input:       "var(--input)",
        ring:        "var(--ring)",
        background:  "var(--background)",
        foreground:  "var(--foreground)",
        primary: {
          DEFAULT:    "var(--primary)",
          foreground: "var(--primary-foreground)",
        },
        secondary: {
          DEFAULT:    "var(--secondary)",
          foreground: "var(--secondary-foreground)",
        },
        destructive: {
          DEFAULT:    "var(--destructive)",
          foreground: "var(--destructive-foreground)",
        },
        muted: {
          DEFAULT:    "var(--muted)",
          foreground: "var(--muted-foreground)",
        },
        accent: {
          DEFAULT:    "var(--accent)",
          foreground: "var(--accent-foreground)",
        },
        card: {
          DEFAULT:    "var(--card)",
          foreground: "var(--card-foreground)",
        },
        popover: {
          DEFAULT:    "var(--popover)",
          foreground: "var(--popover-foreground)",
        },
        gold: {
          DEFAULT:    "var(--gold)",
          foreground: "var(--gold-foreground)",
        },
        success: {
          DEFAULT:    "var(--success)",
          foreground: "var(--success-foreground)",
        },
        "diff-add": {
          DEFAULT:    "var(--diff-add)",
          foreground: "var(--diff-add-foreground)",
        },
        "diff-remove": {
          DEFAULT:    "var(--diff-remove)",
          foreground: "var(--diff-remove-foreground)",
        },
        "diff-modified": {
          DEFAULT:    "var(--diff-modified)",
          foreground: "var(--diff-modified-foreground)",
        },
        "diff-moved": {
          DEFAULT:    "var(--diff-moved)",
          foreground: "var(--diff-moved-foreground)",
        },
        "diff-add-surface":      "var(--diff-add-surface)",
        "diff-remove-surface":   "var(--diff-remove-surface)",
        "diff-modified-surface": "var(--diff-modified-surface)",
        "diff-moved-surface":    "var(--diff-moved-surface)",
        "chart-5":   "var(--chart-5)",
      },
      borderRadius: {
        sm:  "calc(var(--radius) - 4px)",
        md:  "calc(var(--radius) - 2px)",
        lg:  "var(--radius)",
        xl:  "calc(var(--radius) + 4px)",
        "2xl": "calc(var(--radius) + 8px)",
      },
      boxShadow: {
        soft:     "0 1px 2px 0 rgba(28,28,58,0.04), 0 1px 3px 0 rgba(28,28,58,0.06)",
        elevated: "0 8px 24px -8px rgba(28,28,58,0.12), 0 2px 6px -2px rgba(28,28,58,0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
