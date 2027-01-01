# Garage Map

Appli Android hors ligne pour retrouver ses outils, fournitures et consommables dans un garage : chaque meuble porte une lettre, chaque étagère un numéro, et la recherche allume le bon emplacement.

- Architecture : [docs/architecture.md](docs/architecture.md)
- Feuille de route : [docs/roadmap.md](docs/roadmap.md)

```bash
npm ci
npm test
npm run typecheck
npm run lint
```

**Installer** : télécharger l'APK de la [dernière version](https://github.com/BadRom1/garage-map/releases/latest), et l'installer par-dessus l'ancienne. Tous les appareils d'un groupe doivent avoir la même.

La CI teste chaque changement et compile un APK, joint à l'exécution. Sur `main`, elle le publie aussi dans les versions GitHub, sous le numéro « majeure.mineure » d'`app.json` suivi du numéro de l'exécution. L'APK est signé avec la clé du projet, créée une seule fois par `scripts/create-signing-key.sh` et gardée hors du dépôt. Sans cette clé (dans un fork, par exemple), il est signé avec une clé de debug et n'est pas publié.

**Tests d'écran** : la CI les joue sur un émulateur avant toute publication. Chez soi, avec [Maestro](https://docs.maestro.dev) et un émulateur démarré : `scripts/test-screens.sh appli.apk` (l'APK doit contenir l'architecture de l'émulateur).
