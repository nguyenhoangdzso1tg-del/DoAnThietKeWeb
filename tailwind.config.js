/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./*.html", "./*.js"],
  // Dùng cùng cơ chế với theme-init.js: html[data-theme="dark"]
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: { extend: {} },
  plugins: []
};
