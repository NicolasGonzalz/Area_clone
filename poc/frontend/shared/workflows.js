// Données de démonstration, identiques pour les 3 candidats.
// XSS_NAME est un nom saisi par un attaquant : s'il est interprété comme du HTML, onerror s'exécute.
export const XSS_NAME = '<img src=x onerror="window.__xss=1">';
export const initialWorkflows = ["Gmail → Discord", XSS_NAME];
