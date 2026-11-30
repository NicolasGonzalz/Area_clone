import { XSS_NAME } from "../../shared/workflows.js";

// Contrôle négatif du test XSS : l'échappatoire du framework exécute le HTML.
export default function UnsafeControl() {
  return (
    <main>
      <p dangerouslySetInnerHTML={{ __html: XSS_NAME }} />
    </main>
  );
}
