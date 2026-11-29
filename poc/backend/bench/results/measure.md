Machine : 16 cœurs, 15 Go, Docker 29.9.3. Exécuté le 2026-11-29T15:56:26+01:00.
Fan-out : 500 appels simultanés vers un service qui répond en 200 ms (minimum théorique ≈ 200 ms).

| Mesure | fastify | fastapi | go-chi |
|---|---|---|---|
| Lignes de code (sans blancs ni commentaires) | 55 | 58 | 166 |
| Build sans cache (s) | 21.9 | 21.4 | 35.2 |
| Taille de l'image (Mo) | 256 | 266 | 32 |
| Paquets dans l'image (OS + libs) | 284 | 130 | 31 |
| CVE HIGH / CRITICAL (Trivy) | 10 / 0 | 59 / 0 | 2 / 0 |
| Démarrage à froid jusqu'au 1er /health (ms) | 1192 | 1668 | 425 |
| RAM au repos | 29.71MiB | 41.16MiB | 7.148MiB |
| Fan-out 500 appels, 3 essais à froid (ms) | 832 / 868 / 799 | échec HTTP 500 après 9.0 s / échec HTTP 500 après 5.4 s / échec HTTP 500 après 5.4 s | 298 / 273 / 286 |
| RAM après fan-out | 59.94MiB | 50.88MiB | 30.11MiB |
