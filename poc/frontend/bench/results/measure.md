Machine : 16 cœurs, 15 Go, Docker 29.9.3. Exécuté le 2026-11-29T17:16:04+01:00.

| Mesure | react | vue | svelte |
|---|---|---|---|
| Lignes de code (src + index.html + vite.config.js) | 94 | 81 | 83 |
| Build Docker sans cache (s) | 18.4 | 16.5 | 26.9 |
| JS servi, brut (Ko) | 277.0 | 130.7 | 103.6 |
| JS servi, gzip -9 (Ko) | 86.0 | 46.8 | 35.0 |
| Paquets installés (total) | 228 | 129 | 166 |
| Paquets installés (prod) | 6 | 29 | 52 |
| npm audit HIGH / CRITICAL (total) | 0 / 0 | 0 / 0 | 0 / 0 |
| npm audit HIGH / CRITICAL (prod) | 0 / 0 | 0 / 0 | 0 / 0 |
| Lint anti-échappatoire : erreurs | 1 : react/no-danger @ UnsafeControl.jsx | 1 : vue/no-v-html @ UnsafeControl.vue | 1 : svelte/no-at-html-tags @ UnsafeControl.svelte |
