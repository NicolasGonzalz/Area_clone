import react from "eslint-plugin-react";

// Seule règle activée : interdire l'échappatoire HTML brut (dangerouslySetInnerHTML).
export default [
  {
    files: ["src/**/*.jsx"],
    plugins: { react },
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: { "react/no-danger": "error" },
  },
];
