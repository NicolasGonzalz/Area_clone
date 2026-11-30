import svelte from "eslint-plugin-svelte";

// Seule règle activée : interdire l'échappatoire HTML brut ({@html}).
export default [
  ...svelte.configs.base,
  { files: ["src/**/*.svelte"], rules: { "svelte/no-at-html-tags": "error" } },
];
