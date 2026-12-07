# Neon Sandbox Pro pour Windows

Une appli Windows qui ouvre https://workspaceneon.netlify.app dans sa propre fenêtre (Tauri 2 + WebView2, le moteur d'Edge, déjà présent sur Windows 10 et 11). Comme l'appli Android, elle reprend le site : chaque mise à jour du site y apparaît sans réinstaller.

- Seules les pages du site s'ouvrent dans l'appli ; les autres liens partent dans le navigateur par défaut.
- Le site n'a aucun accès au PC (aucune commande Tauri exposée).
- Connexion, modules, fichiers : le même compte que sur le site.

## Construire

GitHub › Actions › « Appli Windows » › Run workflow (ou tout push qui touche `windows/`). À la fin, l'artefact `neon-sandbox-pro-windows` contient :

- `…_x64-setup.exe` : installation pour l'utilisateur courant, sans droits administrateur (conseillé) ;
- `…_x64_fr-FR.msi` : installation pour tout le PC.

Les icônes sont générées à la construction depuis `public/icon-512.png`.

## À savoir

- L'installateur n'est pas signé : Windows SmartScreen affiche « Windows a protégé votre ordinateur » → « Informations complémentaires » → « Exécuter quand même ». Pour l'éviter : un certificat de signature de code (payant), ou une publication sur le Microsoft Store (compte développeur, MSIX via PWABuilder).
- Sans installer quoi que ce soit, Edge ou Chrome proposent déjà « Installer Neon Sandbox Pro » (icône dans la barre d'adresse) : même résultat, mises à jour comprises.
