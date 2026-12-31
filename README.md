# Garage Map

Appli Android hors ligne pour retrouver ses outils, fournitures et consommables dans un garage : chaque meuble porte une lettre, chaque étagère un numéro, et la recherche allume le bon emplacement.

- Architecture : [docs/architecture.md](docs/architecture.md)
- Feuille de route : [docs/roadmap.md](docs/roadmap.md)

```bash
npm ci
npm test
npm run typecheck
```

La CI teste chaque changement et compile un APK d'essai, joint à l'exécution. Il est signé avec une clé de debug : pas de version publiée tant qu'une clé privée n'est pas en place.
