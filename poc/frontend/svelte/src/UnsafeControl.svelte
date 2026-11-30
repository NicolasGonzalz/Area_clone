<script>
  import { XSS_NAME } from "../../shared/workflows.js";
  // Contrôle négatif du test XSS : l'échappatoire du framework exécute le HTML.
</script>

<main>
  <p>{@html XSS_NAME}</p>
</main>
