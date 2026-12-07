# Vente de la formule Pro — brouillons, NON PUBLIÉS

Rien n'est en vente : `VENTES_OUVERTES = false` (`src/lib/plan.ts`). Ces textes sont des brouillons à faire relire (juriste, CCI ou service « Entreprendre » de la mairie) avant toute publication. Ils ne constituent pas un avis juridique.

## Avant d'ouvrir la vente (dans l'ordre)

1. **Déclarer l'activité** sur formalites.entreprises.gouv.fr (micro-entreprise, gratuit, cumulable avec un emploi salarié, vérifier la clause d'exclusivité du contrat de travail) → numéro SIRET. Vendre des abonnements de façon régulière n'est pas une vente occasionnelle entre particuliers.
2. **TVA** : Ko-fi n'est pas « merchant of record » ; c'est au vendeur de gérer la TVA. En micro-entreprise sous la franchise en base : mention « TVA non applicable, art. 293 B du CGI ». Ventes à des particuliers d'autres pays de l'UE au-delà de 10 000 € par an : TVA du pays du client (guichet OSS).
3. **Mentions légales** (`/mentions-legales`) : ajouter le statut (entrepreneur individuel), le SIRET, une adresse de contact (formulaire ou adresse dédiée, pas l'adresse personnelle) ; la médiation de la consommation (adhérer à un médiateur, obligatoire pour vendre à des consommateurs).
4. **Confidentialité** : ajouter Ko-fi (et son prestataire de paiement) comme destinataire ; données reçues par le webhook (nom affiché, e-mail du payeur, montant, formule) ; base légale = exécution du contrat ; conservation des pièces comptables 10 ans.
5. **Publier** `cgv.md` (page `/cgv`) et la rétractation en ligne (`retractation.md`, fonction de rétractation en ligne exigée depuis le 19 juin 2026).
6. **Parcours d'achat** : case à cocher non pré-cochée avant le bouton Ko-fi : « Je demande l'accès immédiat à Pro et je reconnais perdre mon droit de rétractation. » ; envoyer ensuite une confirmation (e-mail) qui reprend cet accord.
7. **Webhook Ko-fi** (voir plus bas) puis passer `VENTES_OUVERTES` à `true`.

## Webhook Ko-fi (conception, non codé)

- Route `POST /api/kofi` (hors CSRF, comme `/mcp/`) : corps `application/x-www-form-urlencoded`, champ `data` = JSON.
- Vérifier `data.verification_token` contre la variable d'environnement `KOFI_VERIFICATION_TOKEN` (comparaison à temps constant) ; sinon 401.
- Ne traiter que `type === 'Subscription'` (et `tier_name` = « Pro ») ; ignorer `Donation` / `Shop Order`. Dédoublonner par `kofi_transaction_id`.
- Relier le paiement au compte par l'e-mail du payeur (`data.email`) ; si aucun compte ne correspond, garder le paiement en attente et l'appliquer à la création du compte avec cet e-mail.
- Ko-fi ne prévient pas de la fin d'un abonnement : chaque paiement donne Pro jusqu'à `date + 1 mois + 3 jours`. Sans nouveau paiement, retour au gratuit (rien n'est supprimé).
- Table `subscriptions` (user_id, email, kofi_transaction_id unique, tier, paid_at, pro_until) + migration Drizzle. `formuleAffichee({ pro })` lit `pro_until > now`.
- Toujours Pro sans paiement : l'administrateur (`SECURITY_ADMIN_EMAIL` / `LEGACY_OWNER_EMAIL`).

## Limites du gratuit (à appliquer côté serveur à l'ouverture)

- 10 modules : refus dans `createModule` (et MCP `creer_module`) au-delà, jamais de suppression.
- 10 messages Maily par jour : compteur par compte dans le store Blobs `maily-usage` (comme `CLAUDE_PER_DAY`).
- Pro seulement : Claude dans Maily, copie des images à l'import, MCP, Fichiers, Versions précédentes.
