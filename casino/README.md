# Casino : suivi de roulette américaine

Site web pour noter les numéros qui sortent sur une table de roulette américaine (0 et 00), seul ou à plusieurs, avec une prédiction de la couleur et du numéro du prochain tour.

- **Connexion obligatoire.** Un compte administrateur est créé au premier démarrage. Il ne peut pas être supprimé, et lui seul peut créer, réinitialiser et supprimer les comptes.
- **Plan du casino.** L'administrateur téléverse l'image de l'intérieur du casino et y place des emplacements numérotés, un par table de roulette. Chaque table du site est rattachée à un emplacement, et se crée depuis le bouton de cet emplacement.
- **Tables privées, avec code ou publiques**, au choix de la personne qui crée la table. Une table « Avec code » se rejoint avec un code de partage de 8 caractères, ou avec un lien.
- **Synchronisation en direct** : sur une table partagée, un numéro noté par une personne apparaît tout de suite chez les autres.
- **Un numéro toutes les 5 secondes au plus** par table, pour tout le monde, pour éviter les doublons et les clics en rafale.
- **Tapis au clic** : un clic gauche sur un numéro l'ajoute. Le clavier (dont la barre d'espace) n'ajoute jamais rien.
- **Liste des personnes en ligne** à gauche de chaque page, avec leur photo.
- **Mon compte** : pseudo, mot de passe et photo de profil.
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
| `SPIN_COOLDOWN_MS` | Délai entre deux numéros sur une même table, en millisecondes | `5000` |

Les données sont dans `data/db.json` (les mots de passe y sont hachés avec scrypt, jamais en clair). Les images (plan du casino, photos de profil) sont dans `data/media/`. Ce dossier n'est pas envoyé sur GitHub.

Derrière un proxy (Nginx, Caddy…), laisse passer l'en-tête `Host` d'origine, désactive la mise en mémoire tampon pour `/api/stream` (sinon le direct arrive en retard) et autorise des envois d'au moins 8 Mo pour l'image du plan (avec Nginx : `client_max_body_size 8m;`).

## Premiers pas (admin)

1. Connecte-toi avec le compte admin, puis ouvre **Plan du casino**.
2. Clique sur **Modifier le plan**, puis **Changer l'image du plan** : choisis ta capture de l'intérieur du casino. Elle est réduite dans le navigateur avant l'envoi.
3. Clique sur le plan, à l'endroit de chaque table de roulette : un emplacement numéroté apparaît (1, 2, 3…). Fais glisser un numéro pour le déplacer ; choisis-le pour changer son numéro ou le supprimer.
4. Clique sur **Terminer**, puis crée les comptes des joueurs dans **Utilisateurs**.

Les positions sont enregistrées en pourcentage de l'image : si tu changes l'image pour une autre de même cadrage, les emplacements restent au bon endroit.

## Les pages

| Adresse | Page |
|---|---|
| `/connexion` | Connexion |
| `/casino` | Plan du casino : les emplacements, leurs tables, et le bouton « Créer une table ici » |
| `/tables` | Toutes les tables que tu peux voir, rangées par numéro d'emplacement, avec des filtres |
| `/tables/<id>` | Une table, avec trois onglets dans la même page : Jeu, Statistiques, Paramètres |
| `/rejoindre` et `/rejoindre/<code>` | Rejoindre une table avec son code de partage |
| `/utilisateurs` | Gestion des comptes (admin seulement) |
| `/compte` | Ton pseudo, ta photo et ton mot de passe |

Les onglets de l'en-tête sont de vraies pages, chacune avec son adresse. Les onglets d'une table (Jeu, Statistiques, Paramètres) changent sans recharger la page, pour passer de l'un à l'autre instantanément ; le site se souvient du dernier onglet ouvert pour chaque table.

Une adresse ouverte sans être connecté renvoie vers la connexion, puis vers la page demandée. Une table que tu n'as pas le droit de voir répond « page introuvable ».

## Créer et partager une table

Une table se crée uniquement depuis le plan : choisis un emplacement, puis **Créer une table ici**. Une fenêtre demande son nom et son partage.

| Partage | Qui la voit | Où elle apparaît |
|---|---|---|
| **Privée** | Seulement toi | Sur le plan et dans Tables, pour toi |
| **Avec code** | Toi et les personnes qui ont rejoint avec le code | Pour toi et les membres |
| **Publique** | Tous les comptes | Sur le plan et dans Tables, pour tout le monde |

- **Code de partage** : dans l'onglet Paramètres d'une table « Avec code ». Boutons pour copier le code ou le lien `/rejoindre/ABCD-EFGH`.
- **Rejoindre** : bouton **Rejoindre** en haut de chaque page, puis taper le code. Ou ouvrir le lien reçu, qui montre la table avant de la rejoindre.
- **Nouveau code** : le propriétaire peut changer le code. L'ancien ne marche plus, les membres gardent leur accès.
- **Retirer** un membre : dans Paramètres. Un membre peut aussi quitter la table lui-même.
- Repasser une table en **Privée** la cache aux membres sans les retirer : ils la retrouvent si elle repasse « Avec code ».
- 8 codes faux en 15 minutes bloquent les essais de ce compte pendant 15 minutes.

## Noter les numéros

- Un **clic gauche** sur un numéro du tapis l'ajoute. Les touches du clavier, dont la barre d'espace, n'ajoutent rien.
- Après chaque numéro, la table attend **5 secondes** avant d'en accepter un autre, quelle que soit la personne qui clique. Le tapis est grisé avec un compte à rebours.
- **Annuler le dernier** retire le dernier numéro et lève le délai, pour corriger une erreur de clic tout de suite.

## Personnes en ligne

La colonne de gauche (en haut sur téléphone) liste les comptes connectés en ce moment, avec leur photo et la table où chacun se trouve. Le nom d'une table n'apparaît que si tu as le droit de la voir. Les personnes qui regardent la même table que toi sont mises en avant.

## Comptes et droits

| | Admin | Joueur |
|---|---|---|
| Créer des tables (depuis un emplacement), noter des numéros sur les tables qu'il voit | Oui | Oui |
| Placer les emplacements et changer l'image du plan | Oui | Non |
| Annuler le dernier numéro | Sur ses tables, et sur les tables publiques | S'il l'a ajouté lui-même, ou sur ses tables |
| Renommer, changer d'emplacement, retirer des membres, vider, supprimer une table | Sur ses tables, et sur les tables publiques | Sur ses tables |
| Changer le partage, créer un nouveau code | Sur ses tables | Sur ses tables |
| Voir les tables privées des autres | Non | Non |
| Changer son pseudo, sa photo, son mot de passe | Oui | Oui |
| Créer, réinitialiser, supprimer des comptes | Oui | Non |
| Peut être supprimé | Jamais | Par l'admin |

Un compte créé par l'admin reçoit un mot de passe provisoire : la personne doit le changer à sa première connexion. Le pseudo sert aussi à se connecter. Quand l'admin supprime un compte, les tables de ce compte lui sont transférées et sa photo est effacée.

Les images envoyées (plan, photos) sont réduites dans le navigateur, puis vérifiées par le serveur : seuls les vrais fichiers PNG, JPEG ou WebP sont acceptés (8 Mo au plus pour le plan, 512 Ko pour une photo). Elles ne sont visibles que par les comptes connectés.

## Comment la prédiction est calculée

Le code est dans `lib/predict.js`.

**Couleur.** Le calcul part des chances réelles de la roulette américaine : 47,4 % rouge, 47,4 % noir, 5,3 % vert. Puis :

1. **Série en cours.** Le site regarde, sur cette table, ce qui est sorti après toutes les séries de la même longueur que la série en cours (1, 2, 3… 6 ou plus de la même couleur). Si, après 3 rouges ou 3 noirs, la couleur a changé 70 % du temps, la prédiction penche vers l'autre couleur. S'il n'y a pas d'effet, elle reste à 50/50 entre rouge et noir.
2. **Penchant de la table.** Si une couleur sort plus que l'autre sur l'ensemble de la table, la prédiction en tient compte, très prudemment.
3. **Vert.** Il suit la fréquence du 0 et du 00 sur la table, en restant proche de 5,3 %.

Chaque fois, les données comptent d'autant plus qu'il y a de cas notés. Avec peu de tours, la prédiction reste proche des chances réelles, pour ne pas suivre un simple coup de hasard.

**Numéro.** Chance de la couleur prédite multipliée par la part de chaque numéro dans sa couleur, tirée vers 1 sur 38 tant qu'il y a peu de tours.

**Vérifications affichées par le site (onglet Statistiques) :**

- le **tableau des séries** : pour chaque longueur de série, combien de fois la couleur a changé, comparé aux 47,4 % d'une roulette équitable, avec un test statistique à 99 % ;
- le **test d'équité des numéros** (khi², à partir de 190 tours) ;
- le **taux de réussite des prédictions** : avant chaque tour ajouté, le site enregistre ce qu'il prédisait, puis compte ses réussites.

Sur une roulette équitable, chaque tour est indépendant : la prédiction restera vers 47 % et son taux de réussite aussi. Elle ne dépasse le hasard que si le jeu suit vraiment une règle, par exemple faire changer la couleur après une série.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `server.js` | Serveur HTTP : pages, API, images, sécurité, démarrage |
| `lib/auth.js` | Mots de passe (scrypt), sessions, limite des tentatives |
| `lib/store.js` | Lecture et écriture de `data/db.json` et des images de `data/media/` |
| `lib/access.js` | Qui peut voir ou gérer une table, résumé et vue d'une table |
| `lib/live.js` | Flux en direct (Server-Sent Events) : tables, plan, personnes en ligne |
| `lib/predict.js` | Analyse des tours et prédiction |
| `views/*.html` | Une page HTML par adresse |
| `public/js/*.js` | Le script de chaque page, plus `common.js` (en-tête, Rejoindre, liste en ligne, flux en direct) |
| `public/css/site.css` | Le style de tout le site |

Chaque onglet du navigateur ouvre un seul flux `/api/stream`. Le serveur y envoie la liste des personnes en ligne, un signal quand le plan ou une table change, et, sur la page d'une table, un signal à chaque nouveau numéro. La page recharge alors seulement ce qui a changé.

## Tests

```bash
npm test
```

Les tests vérifient :

- les comptes : admin non supprimable, mot de passe provisoire, droits, suppression d'un compte avec transfert de ses tables ;
- le plan : emplacements réservés à l'admin, numéros uniques, image refusée si ce n'est pas une vraie image ;
- les tables : création seulement depuis un emplacement, privée, avec code (rejoindre, nouveau code, retirer un membre), publique ;
- le délai de 5 secondes entre deux numéros, commun à toute la table, et levé par « Annuler le dernier » ;
- le profil : pseudo unique, photo (format vérifié, taille limitée) ;
- le direct : plan mis à jour, numéro noté par une autre personne, liste des personnes en ligne, accès retiré ;
- les pages : redirection vers la connexion, onglets d'une table dans la même page, page Utilisateurs réservée à l'admin ;
- la sécurité : requêtes venues d'autres sites, accès aux fichiers hors du dossier public, limite des tentatives de connexion et des codes faux ;
- la prédiction : un jeu simulé qui fait changer la couleur 70 % du temps après une série doit être détecté, et une roulette équitable ne doit pas l'être.
