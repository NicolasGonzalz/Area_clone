# Questions d'architecture

Chaque membre porte une question technique à investiguer. Elle servira de base à sa défense individuelle au jalon
final.

| Membre | Question | Pourquoi elle compte | Comment on la tranche |
|---|---|---|---|
| Marin | Où vit la clé qui chiffre les tokens OAuth, et comment la faire tourner sans casser les tokens déjà stockés ? | Les hooks utilisent ces tokens sans utilisateur connecté (SEC-CRYPTO). | PoC de chiffrement authentifié avec deux versions de clé, puis lecture d'un dump de la base. |
| Daniel | Comment garantir qu'un événement détecté par un hook ne lance qu'un seul run, et qu'une réaction n'a pas son effet deux fois, même si le worker est tué en plein run ou si un node est rejoué ? | C'est le cœur du moteur, et la base d'ENG-RETRY. Le PoC persistance prouve la dédup et la prise de job, mais aucun worker n'y est tué en plein traitement. | PoC : worker tué (`SIGKILL`) au milieu d'un run sur la file en table Postgres (`SKIP LOCKED`, prise avec bail), puis redémarré. On compte les runs et les effets reçus par un faux service. pg-boss est comparé si ENG-ASYNC entre dans la sélection. |
| Evans | Sous quelle forme faire le builder de workflows pour qu'il reste accessible (WCAG AA), mapping `{{ … }}` compris ? | Le builder est l'écran le plus complexe et n'existe que sur le web. | Maquette en canvas contre maquette en liste d'étapes, passées à axe et au clavier seul. **Réponse :** canvas retenu ([builder-web.md](builder-web.md)). Le builder codé passe axe et le parcours au clavier seul ([accessibility.md](accessibility.md)) ; la version en liste n'a pas été codée ni mesurée. |
| Nicolas | Comment le mobile joint-il un serveur dont l'adresse est saisie par l'utilisateur sans faire passer les tokens en clair ? | Le PoC mobile montre qu'Android refuse le HTTP en clair, alors que la démo se fait sur réseau local. | Tester HTTPS avec un certificat local contre HTTP autorisé uniquement en debug, sur l'APK. |
