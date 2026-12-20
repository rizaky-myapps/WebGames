# Casino : suivi de roulette américaine

Site web pour noter les numéros qui sortent sur une table de roulette américaine (0 et 00), seul ou à plusieurs, avec une prédiction de la couleur et du numéro du prochain tour.

- **Connexion obligatoire.** Un compte administrateur est créé au premier démarrage. Il ne peut pas être supprimé, et lui seul peut créer, réinitialiser et supprimer les comptes utilisateurs.
- **Une vraie page par onglet**, chacune avec son adresse : `/tables`, `/tables/<id>`, `/tables/<id>/statistiques`, `/tables/<id>/parametres`, `/utilisateurs`, `/compte`.
- **Tables privées, sur invitation ou publiques**, au choix de la personne qui crée la table.
- **Synchronisation en direct** : sur une table partagée, un tour noté par une personne apparaît tout de suite chez les autres.
- **Liste des personnes en ligne** à gauche de chaque page, pour tout le monde.
- **Tapis de roulette cliquable** et zone pour taper le dernier numéro sorti.
- **Prédiction de la couleur et du numéro** du prochain tour, avec le taux de réussite des prédictions passées.

Aucune dépendance à installer : il faut seulement Node.js 18 ou plus récent.

## Lancer le site

Avec Node.js installé :

```bash
cd casino
```

```bash
node server.js
```

Ouvre ensuite http://localhost:3000.

Au premier démarrage, la console affiche le nom du compte admin (`admin`) et un **mot de passe provisoire**. Connecte-toi avec : le site te demandera d'en choisir un nouveau.

Pour choisir toi-même le nom et le mot de passe de l'admin dès le premier démarrage :

```bash
ADMIN_USER=patron ADMIN_PASSWORD='un-long-mot-de-passe' node server.js
```

Mot de passe admin oublié : arrête le serveur, puis lance cette commande. Elle affiche un nouveau mot de passe provisoire.

```bash
node server.js --reset-admin
```

### Réglages (variables d'environnement)

| Variable | Rôle | Par défaut |
|---|---|---|
| `PORT` | Port du site | `3000` |
| `HOST` | Adresse d'écoute | `0.0.0.0` |
| `DATA_DIR` | Dossier où sont enregistrés comptes et tables | `casino/data` |
| `ADMIN_USER` | Nom du compte admin créé au premier démarrage | `admin` |
| `ADMIN_PASSWORD` | Son mot de passe (8 caractères minimum) | généré et affiché |
| `COOKIE_SECURE` | Mettre `1` si le site est servi en HTTPS | désactivé |

Les données sont dans `data/db.json` (les mots de passe y sont hachés avec scrypt, jamais en clair). Ce dossier n'est pas envoyé sur GitHub.

Derrière un proxy (Nginx, Caddy…), laisse passer l'en-tête `Host` d'origine et désactive la mise en mémoire tampon pour `/api/stream`, sinon la synchronisation en direct arrive en retard.

## Les pages

| Adresse | Page |
|---|---|
| `/connexion` | Connexion |
| `/tables` | Invitations reçues, création d'une table, tes tables, tables partagées avec toi, tables publiques |
| `/tables/<id>` | Jeu : tapis, dernier numéro, historique, prédiction du prochain tour |
| `/tables/<id>/statistiques` | Réussite des prédictions, séries, équité des numéros, numéros sortis et absents |
| `/tables/<id>/parametres` | Nom, partage, invités, effacer ou supprimer la table |
| `/utilisateurs` | Gestion des comptes (admin seulement) |
| `/compte` | Ton compte et ton mot de passe |

Une adresse ouverte sans être connecté renvoie vers la connexion, puis vers la page demandée. Une table que tu n'as pas le droit de voir répond « page introuvable ».

## Partage des tables

Le choix se fait à la création de la table, et le propriétaire peut le changer ensuite dans Paramètres.

| Partage | Qui la voit | Où elle apparaît |
|---|---|---|
| **Privée** | Seulement toi | « Mes tables » |
| **Sur invitation** | Toi et les personnes que tu invites, une fois l'invitation acceptée | « Partagées avec moi » chez les invités |
| **Publique** | Tous les comptes | « Tables publiques » pour tout le monde |

- **Inviter** : dans Paramètres, tape le nom d'utilisateur. La personne voit l'invitation sur sa page Tables (un compteur s'affiche dans le menu) et peut l'accepter ou la refuser.
- **Retirer** un invité ou annuler une invitation : dans Paramètres. Un invité peut aussi quitter la table lui-même.
- Repasser une table en **privée** cache la table aux invités sans les retirer : ils la retrouvent si elle repasse « sur invitation ».
- Sur une table partagée, chacun note les tours, et tout le monde voit la même table **en direct**. Chaque tour garde le nom de la personne qui l'a ajouté.

## Personnes en ligne

La colonne de gauche (en haut sur téléphone) liste les comptes connectés en ce moment, avec la table où chacun se trouve. Le nom d'une table n'apparaît que si tu as le droit de la voir : une table privée reste secrète. Les personnes qui regardent la même table que toi sont mises en avant.

## Comptes et droits

| | Admin | Utilisateur |
|---|---|---|
| Créer des tables, noter des tours sur les tables qu'il voit | Oui | Oui |
| Annuler le dernier tour | Sur ses tables, et sur les tables publiques | S'il l'a ajouté lui-même, ou sur ses tables |
| Renommer, inviter, vider, supprimer une table | Sur ses tables, et sur les tables publiques | Sur ses tables |
| Changer le partage d'une table | Sur ses tables | Sur ses tables |
| Voir les tables privées des autres | Non | Non |
| Créer, réinitialiser, supprimer des comptes | Oui | Non |
| Peut être supprimé | Jamais | Par l'admin |

Un compte créé par l'admin reçoit un mot de passe provisoire : la personne doit le changer à sa première connexion. Quand l'admin supprime un compte, les tables de ce compte lui sont transférées.

## Comment la prédiction est calculée

Le code est dans `lib/predict.js`.

**Couleur.** Le calcul part des chances réelles de la roulette américaine : 47,4 % rouge, 47,4 % noir, 5,3 % vert. Puis :

1. **Série en cours.** Le site regarde, sur cette table, ce qui est sorti après toutes les séries de la même longueur que la série en cours (1, 2, 3… 6 ou plus de la même couleur). Si, après 3 rouges ou 3 noirs, la couleur a changé 70 % du temps, la prédiction penche vers l'autre couleur. S'il n'y a pas d'effet, elle reste à 50/50 entre rouge et noir.
2. **Penchant de la table.** Si une couleur sort plus que l'autre sur l'ensemble de la table, la prédiction en tient compte, très prudemment.
3. **Vert.** Il suit la fréquence du 0 et du 00 sur la table, en restant proche de 5,3 %.

Chaque fois, les données comptent d'autant plus qu'il y a de cas notés. Avec peu de tours, la prédiction reste proche des chances réelles, pour ne pas suivre un simple coup de hasard.

**Numéro.** Chance de la couleur prédite multipliée par la part de chaque numéro dans sa couleur, tirée vers 1 sur 38 tant qu'il y a peu de tours.

**Vérifications affichées par le site (page Statistiques) :**

- le **tableau des séries** : pour chaque longueur de série, combien de fois la couleur a changé, comparé aux 47,4 % d'une roulette équitable, avec un test statistique à 99 % ;
- le **test d'équité des numéros** (khi², à partir de 190 tours) ;
- le **taux de réussite des prédictions** : avant chaque tour ajouté, le site enregistre ce qu'il prédisait, puis compte ses réussites.

Sur une roulette équitable, chaque tour est indépendant : la prédiction restera vers 47 % et son taux de réussite aussi. Elle ne dépasse le hasard que si le jeu suit vraiment une règle, par exemple faire changer la couleur après une série.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `server.js` | Serveur HTTP : pages, API, sécurité, démarrage |
| `lib/auth.js` | Mots de passe (scrypt), sessions, limite des tentatives de connexion |
| `lib/store.js` | Lecture et écriture de `data/db.json` |
| `lib/access.js` | Qui peut voir ou gérer une table, listes de tables, vue d'une table |
| `lib/live.js` | Flux en direct (Server-Sent Events) : mises à jour des tables, invitations, personnes en ligne |
| `lib/predict.js` | Analyse des tours et prédiction |
| `views/*.html` | Une page HTML par adresse |
| `public/js/*.js` | Le script de chaque page, plus `common.js` (menu, liste en ligne, flux en direct) |
| `public/css/site.css` | Le style de tout le site, clair et sombre |

Chaque onglet ouvre un seul flux `/api/stream`. Le serveur y envoie la liste des personnes en ligne, le nombre d'invitations en attente et, sur une page de table, un signal à chaque changement. La page recharge alors la table, sans recharger l'écran.

## Tests

```bash
npm test
```

Les tests vérifient :

- les comptes : admin non supprimable, mot de passe provisoire, droits, suppression d'un compte avec transfert de ses tables ;
- le partage : tables privées, sur invitation (inviter, accepter, refuser, retirer) et publiques ;
- le direct : invitation reçue, tour noté par une autre personne, liste des personnes en ligne, accès retiré ;
- les pages : redirection vers la connexion, page introuvable pour une table privée d'un autre, page Utilisateurs réservée à l'admin ;
- la sécurité : requêtes venues d'autres sites, accès aux fichiers hors du dossier public, limite des tentatives de connexion ;
- la prédiction : un jeu simulé qui fait changer la couleur 70 % du temps après une série doit être détecté, et une roulette équitable ne doit pas l'être.
