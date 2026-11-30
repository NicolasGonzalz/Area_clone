import vue from "eslint-plugin-vue";

// Seule règle activée : interdire l'échappatoire HTML brut (v-html).
export default [
  ...vue.configs["flat/base"],
  { files: ["src/**/*.vue"], rules: { "vue/no-v-html": "error" } },
];
