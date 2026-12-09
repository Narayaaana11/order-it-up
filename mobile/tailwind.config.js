/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        saffron: {
          DEFAULT: "#F07928",
          hover: "#D96A1A",
          light: "#FFF3E8",
        },
        surface: {
          DEFAULT: "#FFFFFF",
          muted: "#F5F5F5",
        },
        border: "#E5E5E5",
        ink: {
          DEFAULT: "#171717",
          muted: "#737373",
        },
        success: {
          DEFAULT: "#10B981",
          light: "#ECFDF5",
          text: "#047857",
        },
        warning: {
          DEFAULT: "#F59E0B",
          light: "#FEF3C7",
          text: "#B45309",
        },
        destructive: {
          DEFAULT: "#E7000B",
          light: "#FEE2E2",
          text: "#B91C1C",
        },
      },
      fontFamily: {
        sans: ["Geist_400Regular", "System"],
        "sans-medium": ["Geist_500Medium", "System"],
        "sans-semibold": ["Geist_600SemiBold", "System"],
        "sans-bold": ["Geist_700Bold", "System"],
        mono: ["JetBrainsMono_500Medium", "monospace"],
      },
    },
  },
  plugins: [],
};
