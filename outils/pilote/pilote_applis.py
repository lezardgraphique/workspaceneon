"""
pilote_applis.py — Garde la main sur Fort Énigma, Workspace Neon et Néoguet.

Rien n'est mis en ligne sans que tu tapes « pousse ». Netlify redéploie dès que
la branche main change sur GitHub : valider ici = décider de ce qui part en ligne.

COMMANDES
    python pilote_applis.py etat                     état des 3 applis
    python pilote_applis.py maj fort-enigma          voir / tester / valider les mises à jour en attente
    python pilote_applis.py apercu fort-enigma       lancer l'appli en local (main, ou --branche X)
    python pilote_applis.py injecter fort-enigma ... injecter du code sur une branche de test
    python pilote_applis.py publier fort-enigma      pousser main sur GitHub (→ Netlify)
    python pilote_applis.py annuler fort-enigma      revenir à une version publiée précédente

INJECTER DU CODE (3 façons)
    --patch correctif.patch
        applique un patch git (celui que Claude ou un agent te donne)
    --fichier index.html --zone meteo --code bloc.html
        remplace le contenu entre deux marqueurs posés une fois dans le fichier :
            <!-- >>> ZONE meteo -->   ...   <!-- <<< ZONE meteo -->     (HTML)
            /* >>> ZONE meteo */      ...   /* <<< ZONE meteo */        (CSS / JS)
            // >>> ZONE meteo         ...   // <<< ZONE meteo           (JS / Kotlin)
    --fichier style.css --ajouter bloc.css
        ajoute le code à la fin du fichier

    Chaque injection : branche « injection/… » → diff affiché → tests → ton accord
    pour fusionner dans main → « publier » quand tu veux le mettre en ligne.

CONFIGURATION
    Au premier lancement, applis.json est créé à côté du script.
    Mets-y le dossier local de chaque dépôt (là où tu l'as cloné) et, si besoin,
    les commandes de test et d'aperçu. Prérequis : Git installé (git-scm.com).
    Facultatif : GitHub CLI (« gh ») pour voir aussi les demandes de fusion (PR).
"""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import shutil
import socketserver
import subprocess
import sys
import tempfile
import webbrowser
from datetime import datetime
from pathlib import Path

CONFIG = Path(__file__).with_name("applis.json")

# Le script vit dans <dépôt>/outils/pilote/ : les 3 dépôts sont attendus côte à côte
# dans le même dossier parent (ex. C:\Projets\fort-enigma, C:\Projets\workspaceneon…).
# Sinon, corrige « dossier » dans applis.json.
_ICI = Path(__file__).resolve()
PROJETS = _ICI.parents[3] if len(_ICI.parents) > 3 and _ICI.parent.name == "pilote" else Path.home() / "Projets"

CONFIG_DEFAUT = {
    "fort-enigma": {
        "nom": "Fort Énigma",
        "depot": "https://github.com/lezardgraphique/fort-enigma.git",
        "dossier": str(PROJETS / "fort-enigma"),
        "branche": "main",
        "site": "https://fort-enigma.netlify.app",
        "test": "python outils/reparer.py index.html && python outils/references.py",
        "apercu": {"type": "statique", "dossier": "."},
    },
    "workspace-neon": {
        "nom": "Workspace Neon",
        "depot": "https://github.com/lezardgraphique/workspaceneon.git",
        "dossier": str(PROJETS / "workspaceneon"),
        "branche": "main",
        "site": "https://workspaceneon.netlify.app",
        "test": "pnpm install --frozen-lockfile && npx tsc --noEmit && npx vite build",
        "apercu": {"type": "commande", "cmd": "pnpm dev"},
    },
    "neoguet": {
        "nom": "Néoguet",
        "depot": "https://github.com/lezardgraphique/vigie.git",
        "dossier": str(PROJETS / "vigie"),
        "branche": "main",
        "site": "https://neoguet.netlify.app",
        "test": "node web/tests/engine.test.js && node web/tests/robustness.js",
        "apercu": {"type": "statique", "dossier": "web"},
    },
}

# ─────────────────────────── outils ───────────────────────────

VERT, ROUGE, JAUNE, CYAN, GRIS, FIN = "\033[92m", "\033[91m", "\033[93m", "\033[96m", "\033[90m", "\033[0m"
if sys.platform == "win32":
    import os
    os.system("")  # active les couleurs dans la console Windows


def titre(texte: str) -> None:
    print(f"\n{CYAN}━━ {texte} ━━{FIN}")


def git(dossier: Path, *args: str, ok: bool = False) -> str:
    """Lance git et renvoie sa sortie. ok=True : ne s'arrête pas en cas d'erreur."""
    r = subprocess.run(["git", *args], cwd=dossier, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if r.returncode != 0 and not ok:
        raise SystemExit(f"{ROUGE}git {' '.join(args)} a échoué :{FIN}\n{r.stderr.strip()}")
    return r.stdout.strip()


def demander(question: str, choix: str = "on") -> str:
    while True:
        rep = input(f"{JAUNE}{question} [{'/'.join(choix)}] {FIN}").strip().lower()[:1]
        if rep in choix:
            return rep


def confirmer_pousse(nom: str) -> bool:
    rep = input(f"{JAUNE}Tape « pousse » pour mettre {nom} en ligne (autre chose = annuler) : {FIN}")
    return rep.strip().lower() == "pousse"


def charger() -> dict:
    if not CONFIG.exists():
        CONFIG.write_text(json.dumps(CONFIG_DEFAUT, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"{JAUNE}Fichier de configuration créé : {CONFIG}")
        print(f"Vérifie les dossiers locaux et les noms de dépôts, puis relance.{FIN}")
        sys.exit(0)
    return json.loads(CONFIG.read_text(encoding="utf-8"))


def appli(cfg: dict, cle: str) -> tuple[dict, Path]:
    if cle not in cfg:
        raise SystemExit(f"Appli inconnue : {cle}. Choix : {', '.join(cfg)}")
    a = cfg[cle]
    dossier = Path(a["dossier"])
    if not (dossier / ".git").exists():
        print(f"{JAUNE}{dossier} n'est pas un dépôt git.{FIN}")
        if demander(f"Cloner {a['depot']} ici ?") == "o":
            dossier.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["git", "clone", a["depot"], str(dossier)], check=True)
        else:
            sys.exit(1)
    return a, dossier


def propre(dossier: Path) -> bool:
    return git(dossier, "status", "--porcelain") == ""


def exiger_propre(dossier: Path) -> None:
    if not propre(dossier):
        print(git(dossier, "status", "--short"))
        raise SystemExit(f"{ROUGE}Des modifications locales non enregistrées traînent. "
                         f"Enregistre-les (commit) ou mets-les de côté (git stash) avant.{FIN}")


def sur_main_a_jour(a: dict, dossier: Path) -> str:
    b = a.get("branche", "main")
    exiger_propre(dossier)
    git(dossier, "fetch", "--all", "--prune", "--quiet")
    git(dossier, "checkout", "--quiet", b)
    git(dossier, "merge", "--ff-only", "--quiet", f"origin/{b}", ok=True)
    return b


def lancer_tests(a: dict, dossier: Path) -> bool:
    cmd = a.get("test")
    if not cmd:
        print(f"{GRIS}(pas de commande de test configurée){FIN}")
        return True
    print(f"{GRIS}$ {cmd}{FIN}")
    r = subprocess.run(cmd, cwd=dossier, shell=True)
    if r.returncode == 0:
        print(f"{VERT}✓ Tests OK{FIN}")
        return True
    print(f"{ROUGE}✗ Tests en échec{FIN}")
    return False


def lancer_apercu(a: dict, dossier: Path) -> None:
    ap = a.get("apercu", {})
    if ap.get("type") == "statique":
        racine = dossier / ap.get("dossier", ".")
        gestion = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(racine))
        socketserver.TCPServer.allow_reuse_address = True
        with socketserver.TCPServer(("127.0.0.1", 8000), gestion) as serveur:
            print(f"{VERT}Aperçu sur http://localhost:8000  (Ctrl+C pour arrêter){FIN}")
            webbrowser.open("http://localhost:8000")
            try:
                serveur.serve_forever()
            except KeyboardInterrupt:
                print("\nAperçu arrêté.")
    elif ap.get("type") == "commande":
        print(f"{GRIS}$ {ap['cmd']}  (Ctrl+C pour arrêter){FIN}")
        try:
            subprocess.run(ap["cmd"], cwd=dossier, shell=True)
        except KeyboardInterrupt:
            print("\nAperçu arrêté.")
    else:
        print("Aucun aperçu configuré pour cette appli.")


def apercu_branche(a: dict, dossier: Path, ref: str) -> None:
    """Teste une branche dans un dossier temporaire, sans toucher à ton dossier de travail."""
    git(dossier, "worktree", "prune", ok=True)  # nettoie un aperçu précédent interrompu
    tmp = Path(tempfile.mkdtemp(prefix="apercu_"))
    git(dossier, "worktree", "add", "--detach", "--quiet", str(tmp), ref)
    try:
        lancer_apercu(a, tmp)
    finally:
        git(dossier, "worktree", "remove", "--force", str(tmp), ok=True)
        shutil.rmtree(tmp, ignore_errors=True)

# ─────────────────────────── commandes ───────────────────────────


def cmd_etat(cfg: dict, args) -> None:
    for cle, a in cfg.items():
        titre(f"{a['nom']}  ({cle})")
        dossier = Path(a["dossier"])
        if not (dossier / ".git").exists():
            print(f"  {JAUNE}pas encore cloné ici : {dossier}{FIN}")
            continue
        b = a.get("branche", "main")
        git(dossier, "fetch", "--all", "--prune", "--quiet", ok=True)
        print(f"  branche actuelle : {git(dossier, 'branch', '--show-current') or '(détachée)'}")
        print(f"  modifs locales   : {'aucune' if propre(dossier) else JAUNE + 'oui' + FIN}")
        avance = git(dossier, "rev-list", "--count", f"origin/{b}..{b}", ok=True) or "0"
        retard = git(dossier, "rev-list", "--count", f"{b}..origin/{b}", ok=True) or "0"
        print(f"  à publier        : {avance} commit(s)" + (f"  {JAUNE}→ publier{FIN}" if avance != "0" else ""))
        print(f"  déjà en ligne, pas encore chez toi : {retard} commit(s)")
        attente = [x.strip() for x in git(dossier, "branch", "-r", "--no-merged", f"origin/{b}", ok=True).splitlines()
                   if x.strip() and "HEAD" not in x]
        print(f"  en attente de validation : {len(attente)} branche(s)" + (f"  {JAUNE}→ maj{FIN}" if attente else ""))
        for x in attente:
            print(f"     · {x}")
        dernier = git(dossier, "log", "-1", "--format=%cd · %s", "--date=format:%d/%m %H:%M", f"origin/{b}", ok=True)
        print(f"  dernière version en ligne : {dernier}")
        print(f"  site : {a.get('site', '')}")


def cmd_maj(cfg: dict, args) -> None:
    a, dossier = appli(cfg, args.appli)
    b = a.get("branche", "main")
    exiger_propre(dossier)
    git(dossier, "fetch", "--all", "--prune", "--quiet")
    git(dossier, "checkout", "--quiet", b)

    titre(f"{a['nom']} — mises à jour")
    directs = git(dossier, "log", "--format=  %h %cd %an · %s", "--date=format:%d/%m %H:%M", f"{b}..origin/{b}")
    if directs:
        print(f"{JAUNE}Déjà publié sur GitHub (donc en ligne) sans passer par toi :{FIN}\n{directs}")
        git(dossier, "merge", "--ff-only", "--quiet", f"origin/{b}", ok=True)
        print(f"{GRIS}(récupéré dans ton dossier local ; « annuler » permet de revenir en arrière){FIN}")

    if shutil.which("gh"):
        prs = subprocess.run(["gh", "pr", "list", "--state", "open"], cwd=dossier, capture_output=True, text=True)
        if prs.stdout.strip():
            print(f"\nDemandes de fusion ouvertes sur GitHub :\n{prs.stdout.strip()}")

    attente = [x.strip() for x in git(dossier, "branch", "-r", "--no-merged", f"origin/{b}").splitlines()
               if x.strip() and "HEAD" not in x]
    if not attente:
        print(f"\n{VERT}Aucune branche en attente de validation.{FIN}")
        return

    fusionnees = 0
    for ref in attente:
        titre(ref)
        print(git(dossier, "log", "--format=  %h %cd %an · %s", "--date=format:%d/%m %H:%M", f"{b}..{ref}"))
        print(git(dossier, "diff", "--stat", f"{b}...{ref}"))
        while True:
            c = demander("[d]iff complet, [a]perçu, [f]usionner dans main, [i]gnorer", "dafi")
            if c == "d":
                print(git(dossier, "diff", "--color=always", f"{b}...{ref}"))
            elif c == "a":
                apercu_branche(a, dossier, ref)
            elif c == "i":
                break
            elif c == "f":
                r = subprocess.run(["git", "merge", "--no-ff", "-m", f"Validé : {ref}", ref], cwd=dossier)
                if r.returncode != 0:
                    git(dossier, "merge", "--abort", ok=True)
                    print(f"{ROUGE}Conflit : fusion annulée. Demande à Claude de rebaser la branche.{FIN}")
                    break
                if not lancer_tests(a, dossier):
                    if demander("Tests en échec. Annuler cette fusion ?") == "o":
                        git(dossier, "reset", "--hard", "--quiet", "HEAD~1")
                        print("Fusion annulée.")
                        break
                fusionnees += 1
                print(f"{VERT}✓ Fusionnée dans ton main local (pas encore en ligne).{FIN}")
                break

    if fusionnees:
        cmd_publier(cfg, args)


def cmd_apercu(cfg: dict, args) -> None:
    a, dossier = appli(cfg, args.appli)
    if args.branche:
        git(dossier, "fetch", "--all", "--quiet")
        apercu_branche(a, dossier, args.branche)
    else:
        lancer_apercu(a, dossier)


def remplacer_zone(fichier: Path, zone: str, code: str) -> None:
    lignes = fichier.read_text(encoding="utf-8").splitlines(keepends=True)
    debut = next((i for i, l in enumerate(lignes) if f">>> ZONE {zone}" in l), None)
    fin = next((i for i, l in enumerate(lignes) if f"<<< ZONE {zone}" in l), None)
    if debut is None or fin is None or fin < debut:
        raise SystemExit(f"{ROUGE}Marqueurs « >>> ZONE {zone} » / « <<< ZONE {zone} » introuvables "
                         f"dans {fichier.name}.{FIN}")
    if not code.endswith("\n"):
        code += "\n"
    fichier.write_text("".join(lignes[:debut + 1]) + code + "".join(lignes[fin:]), encoding="utf-8")


def cmd_injecter(cfg: dict, args) -> None:
    a, dossier = appli(cfg, args.appli)
    b = sur_main_a_jour(a, dossier)

    nom = args.nom or datetime.now().strftime("%Y%m%d-%H%M")
    branche = f"injection/{nom}"
    git(dossier, "checkout", "--quiet", "-b", branche)
    print(f"Branche de test : {branche}")

    try:
        if args.patch:
            patch = Path(args.patch).resolve()
            if subprocess.run(["git", "apply", "--check", str(patch)], cwd=dossier).returncode != 0:
                raise SystemExit(f"{ROUGE}Le patch ne s'applique pas sur la version actuelle.{FIN}")
            git(dossier, "apply", str(patch))
        elif args.fichier and (args.zone or args.ajouter):
            cible = dossier / args.fichier
            if not cible.exists():
                raise SystemExit(f"{ROUGE}Fichier introuvable : {cible}{FIN}")
            if args.zone:
                if not args.code:
                    raise SystemExit("--zone demande aussi --code <fichier contenant le code>")
                remplacer_zone(cible, args.zone, Path(args.code).read_text(encoding="utf-8"))
            else:
                ajout = Path(args.ajouter).read_text(encoding="utf-8")
                with open(cible, "a", encoding="utf-8") as f:
                    f.write(("\n" if not cible.read_text(encoding="utf-8").endswith("\n") else "") + ajout)
        else:
            raise SystemExit("Précise --patch, ou --fichier avec --zone/--code ou --ajouter.")

        if propre(dossier):
            raise SystemExit(f"{JAUNE}L'injection ne change rien (code identique ?).{FIN}")

        titre("Changements")
        print(git(dossier, "diff", "--color=always"))
        print(git(dossier, "diff", "--stat"))
        git(dossier, "add", "-A")
        git(dossier, "commit", "--quiet", "-m", args.message or f"Injection {nom}")
        tests_ok = lancer_tests(a, dossier)

        while True:
            c = demander("[a]perçu, [f]usionner dans main, [g]arder la branche pour plus tard, [s]upprimer", "afgs")
            if c == "a":
                lancer_apercu(a, dossier)
            elif c == "f":
                if not tests_ok and demander("Les tests ont échoué. Fusionner quand même ?") != "o":
                    continue
                git(dossier, "checkout", "--quiet", b)
                git(dossier, "merge", "--no-ff", "--quiet", "-m", f"Validé : {branche}", branche)
                git(dossier, "branch", "-d", branche)
                print(f"{VERT}✓ Fusionnée dans ton main local (pas encore en ligne).{FIN}")
                cmd_publier(cfg, args)
                return
            elif c == "g":
                git(dossier, "checkout", "--quiet", b)
                print(f"Branche « {branche} » gardée en local. Reprends-la avec : git checkout {branche}")
                return
            elif c == "s":
                git(dossier, "checkout", "--quiet", b)
                git(dossier, "branch", "-D", branche)
                print("Injection abandonnée, rien n'a changé.")
                return
    except SystemExit:
        # en cas d'erreur, on revient proprement sur main sans rien garder
        git(dossier, "reset", "--hard", "--quiet", ok=True)
        git(dossier, "checkout", "--quiet", b, ok=True)
        git(dossier, "branch", "-D", branche, ok=True)
        raise


def cmd_publier(cfg: dict, args) -> None:
    a, dossier = appli(cfg, args.appli)
    b = a.get("branche", "main")
    exiger_propre(dossier)
    git(dossier, "fetch", "--quiet")
    a_publier = git(dossier, "log", "--format=  %h %s", f"origin/{b}..{b}")
    if not a_publier:
        print(f"{VERT}Rien à publier : {a['nom']} en ligne = ta version locale.{FIN}")
        return
    if git(dossier, "rev-list", "--count", f"{b}..origin/{b}") != "0":
        raise SystemExit(f"{ROUGE}GitHub a reçu des changements entre-temps. Lance d'abord « maj ».{FIN}")
    titre(f"Publier {a['nom']}")
    print(a_publier)
    if not confirmer_pousse(a["nom"]):
        print("Publication annulée. Tout reste en local.")
        return
    repere = f"avant-{datetime.now():%Y%m%d-%H%M%S}"
    existants = set(git(dossier, "tag", "--list", "avant-*").splitlines())
    n = 2
    while repere in existants:
        repere = f"avant-{datetime.now():%Y%m%d-%H%M%S}-{n}"
        n += 1
    git(dossier, "tag", repere, f"origin/{b}")         # version en ligne avant publication
    git(dossier, "push", "--quiet", "origin", b)
    git(dossier, "push", "--quiet", "origin", repere, ok=True)
    print(f"{VERT}✓ Publié. Netlify déploie : {a.get('site', '')}{FIN}")
    print(f"{GRIS}Repère de retour arrière : {repere}{FIN}")


def cmd_annuler(cfg: dict, args) -> None:
    a, dossier = appli(cfg, args.appli)
    b = sur_main_a_jour(a, dossier)
    git(dossier, "fetch", "--tags", "--quiet")
    reperes = git(dossier, "tag", "--list", "avant-*", "--sort=-creatordate").splitlines()[:8]
    if not reperes:
        raise SystemExit("Aucun repère « avant-… » : rien à annuler avec cet outil.")
    titre(f"{a['nom']} — revenir à une version précédente")
    for i, t in enumerate(reperes, 1):
        print(f"  {i}. {t}   ({git(dossier, 'log', '-1', '--format=%s', t)})")
    choix = input(f"{JAUNE}Numéro de la version à remettre en ligne (vide = annuler) : {FIN}").strip()
    if not choix.isdigit() or not 1 <= int(choix) <= len(reperes):
        print("Rien n'a changé.")
        return
    cible = reperes[int(choix) - 1]
    print(git(dossier, "diff", "--stat", b, cible))
    git(dossier, "restore", f"--source={cible}", "--staged", "--worktree", ":/")
    if propre(dossier):
        print("Aucune différence avec cette version.")
        return
    git(dossier, "commit", "--quiet", "-m", f"Retour à la version {cible}")
    print(f"{VERT}✓ Retour préparé en local (l'historique est conservé).{FIN}")
    cmd_publier(cfg, args)

# ─────────────────────────── point d'entrée ───────────────────────────


def main() -> None:
    p = argparse.ArgumentParser(description="Valider les mises à jour et injecter du code dans tes applis.",
                                formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__)
    sous = p.add_subparsers(dest="commande", required=True)
    sous.add_parser("etat", help="état des applis")
    for nom, aide in [("maj", "valider les mises à jour en attente"), ("publier", "mettre main en ligne"),
                      ("annuler", "revenir à une version publiée")]:
        sous.add_parser(nom, help=aide).add_argument("appli")
    sp = sous.add_parser("apercu", help="lancer l'appli en local")
    sp.add_argument("appli")
    sp.add_argument("--branche", help="ex. origin/correctif-xyz")
    sp = sous.add_parser("injecter", help="injecter du code sur une branche de test")
    sp.add_argument("appli")
    sp.add_argument("--patch", help="fichier .patch / .diff")
    sp.add_argument("--fichier", help="fichier du projet à modifier (chemin relatif)")
    sp.add_argument("--zone", help="nom de la zone entre marqueurs")
    sp.add_argument("--code", help="fichier contenant le code à mettre dans la zone")
    sp.add_argument("--ajouter", help="fichier contenant le code à ajouter en fin de fichier")
    sp.add_argument("--nom", help="nom court de l'injection (défaut : date)")
    sp.add_argument("-m", "--message", help="message de commit")
    args = p.parse_args()

    if not shutil.which("git"):
        raise SystemExit("Git n'est pas installé : https://git-scm.com/download/win")
    cfg = charger()
    {"etat": cmd_etat, "maj": cmd_maj, "apercu": cmd_apercu, "injecter": cmd_injecter,
     "publier": cmd_publier, "annuler": cmd_annuler}[args.commande](cfg, args)


if __name__ == "__main__":
    main()
