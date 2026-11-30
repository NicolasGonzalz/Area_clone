<script setup>
import { XSS_NAME } from "../../shared/workflows.js";
// Contrôle négatif du test XSS : l'échappatoire du framework exécute le HTML.
</script>

<template>
  <main>
    <p v-html="XSS_NAME"></p>
  </main>
</template>
