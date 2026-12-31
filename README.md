# Garage Map

Appli Android hors ligne pour retrouver ses outils, fournitures et consommables dans un garage : chaque meuble porte une lettre, chaque étagère un numéro, et la recherche allume le bon emplacement.

- Architecture : [docs/architecture.md](docs/architecture.md)
- Feuille de route : [docs/roadmap.md](docs/roadmap.md)

```bash
npm ci
npm test
npm run typecheck
```

La CI teste chaque changement et compile un APK, joint à l'exécution. Il est signé avec la clé du projet, créée une seule fois par `scripts/create-signing-key.sh` et gardée hors du dépôt. Sans cette clé (dans un fork, par exemple), il est signé avec une clé de debug et ne sert qu'aux essais.
