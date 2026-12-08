# Pilote des applis

Outil local (Windows) pour garder la main sur **Fort Énigma**, **Workspace Neon** et **Néoguet** :
valider les mises à jour avant leur mise en ligne et injecter du code sur une branche de test.

Rien ne part sur GitHub (donc sur Netlify) sans que tu tapes **« pousse »**.
Le même outil est présent dans les trois dépôts (`outils/pilote/`) : il pilote les trois
depuis n'importe lequel.

## Mise en place (une fois)

1. Installer Git : https://git-scm.com/download/win (et Node.js + pnpm pour Workspace Neon).
2. Cloner les trois dépôts côte à côte, par exemple dans `C:\Projets` :
   ```
   git clone https://github.com/lezardgraphique/fort-enigma.git
   git clone https://github.com/lezardgraphique/workspaceneon.git
   git clone https://github.com/lezardgraphique/vigie.git
   ```
3. Double-cliquer sur `pilote.bat` (ou `py pilote_applis.py etat`).
   Le premier lancement crée `applis.json` (non versionné) : vérifier les dossiers,
   puis relancer.

## Commandes

| Commande | Effet |
| --- | --- |
| `etat` | état des 3 applis : modifs locales, à publier, branches en attente |
| `maj <appli>` | voir, tester et valider les branches en attente (agents, veille) |
| `apercu <appli> [--branche origin/x]` | lancer l'appli en local |
| `injecter <appli> …` | injecter du code sur une branche `injection/…` |
| `publier <appli>` | mettre main en ligne après « pousse » |
| `annuler <appli>` | remettre en ligne une version précédente |

Applis : `fort-enigma`, `workspace-neon`, `neoguet`.

## Injecter du code

```
py pilote_applis.py injecter fort-enigma --patch correctif.patch
py pilote_applis.py injecter fort-enigma --fichier index.html --zone annonce --code bloc.html
py pilote_applis.py injecter neoguet --fichier web/app.css --ajouter regles.css
```

Marqueurs de zone, posés une fois dans le fichier :
`<!-- >>> ZONE nom -->` … `<!-- <<< ZONE nom -->` (HTML),
`/* >>> ZONE nom */` … `/* <<< ZONE nom */` (CSS/JS),
`// >>> ZONE nom` … `// <<< ZONE nom` (JS/Kotlin).
