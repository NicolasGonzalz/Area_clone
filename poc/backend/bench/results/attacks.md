Attendu par le contrat : **400** et aucune ligne créée en base. Exécuté le 2026-11-30T12:54:47+01:00.

| Cas | fastify | fastapi | go-chi | fastify-hardened |
|---|---|---|---|---|
| 1. champ requis manquant (steps) | 400, aucune ligne | 422, aucune ligne | 400, aucune ligne | 400, aucune ligne |
| 2. mauvais type (name = 123) | 201, LIGNE CRÉÉE | 422, aucune ligne | 400, aucune ligne | 400, aucune ligne |
| 3. champ en trop (is_admin) | 201, LIGNE CRÉÉE | 201, LIGNE CRÉÉE | 400, aucune ligne | 400, aucune ligne |
| 4. clé __proto__ | 400, aucune ligne | 201, LIGNE CRÉÉE | 400, aucune ligne | 400, aucune ligne |
| 5. liste steps vide | 400, aucune ligne | 422, aucune ligne | 400, aucune ligne | 400, aucune ligne |
| 6. JSON malformé | 400, aucune ligne | 422, aucune ligne | 400, aucune ligne | 400, aucune ligne |
| 7. corps de 50 Mo | 413, aucune ligne, 0.003731s | 422, aucune ligne, 0.932258s | 400, aucune ligne, 1.938857s | 413, aucune ligne, 0.002581s |
