# Casino : suivi de roulette américaine

Site web pour noter les numéros qui sortent sur une table de roulette américaine (0 et 00), seul ou à plusieurs, avec une prédiction de la couleur et du numéro du prochain tour.

- **Connexion obligatoire.** Un compte administrateur est créé au premier démarrage. Il ne peut pas être supprimé, et lui seul peut créer, réinitialiser et supprimer les comptes.
- **Plan du casino.** L'administrateur téléverse l'image de l'intérieur du casino et y place des emplacements numérotés, un par table de roulette. Chaque table du site est rattachée à un emplacement, et se crée depuis le bouton de cet emplacement.
- **Tables privées, avec code ou publiques**, au choix de la personne qui crée la table. Une table « Avec code » se rejoint avec un code de partage de 8 caractères, ou avec un lien.
- **Synchronisation en direct** : sur une table partagée, un numéro noté par une personne apparaît tout de suite chez les autres.
- **Un numéro toutes les 5 secondes au plus** par table, pour tout le monde, pour éviter les doublons et les clics en rafale (délai réglable).
- **Tapis au clic** : un clic gauche sur un numéro l'ajoute. Le clavier (dont la barre d'espace) n'ajoute jamais rien.
- **Liste des personnes en ligne** à gauche de chaque page, avec leur photo.
- **Mon compte** : pseudo, mot de passe et photo de profil.
- **Jeu et statistiques sur le même onglet** : le tapis et l'historique complet à gauche, la prédiction et les statistiques à droite.
- **Historique précis** des 1 000 derniers tours : numéro, couleur, heure, personne, et la prédiction affichée juste avant que le numéro tombe (couleur et numéro, avec leur pourcentage, juste ou ratée). Export CSV.
- **Prédiction qui apprend sur chaque table** : plusieurs stratégies sont testées tour par tour, et celles qui prévoient le mieux la table prennent le plus de poids.
- **Réglages du site** dans `config.json`, modifiables depuis la page « Réglages » de l'admin.

Aucune dépendance à installer : il faut seulement Node.js 18 ou plus récent.

## Lancer le site

Avec Node.js installé, depuis le dossier du dépôt :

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

### Variables d'environnement

| Variable | Rôle | Par défaut |
|---|---|---|
| `PORT` | Port du site | `3000` |
| `HOST` | Adresse d'écoute | `0.0.0.0` |
| `DATA_DIR` | Dossier où sont enregistrés comptes et tables | `data` |
| `CONFIG_FILE` | Fichier des réglages du site | `config.json` |
| `ADMIN_USER` | Nom du compte admin créé au premier démarrage | `admin` |
| `ADMIN_PASSWORD` | Son mot de passe (8 caractères minimum) | généré et affiché |
| `COOKIE_SECURE` | Mettre `1` si le site est servi en HTTPS | désactivé |

### Réglages du site (`config.json`)

Les autres réglages sont dans `config.json`, à la racine. L'admin les change depuis la page **Réglages** (onglet de l'en-tête) : ils s'appliquent tout de suite, sans redémarrer, et les pages ouvertes sont prévenues. Le fichier peut aussi être modifié à la main : le serveur le relit tout seul. Une valeur absente ou hors limites reprend sa valeur par défaut.

| Réglage | Rôle | Par défaut | Limites |
|---|---|---|---|
| `site.name` | Nom affiché en haut des pages (le dernier mot en doré) | `Casino Roulette` | 40 caractères |
| `site.casino` | Nom du casino au-dessus du plan | `Los Santos` | 40 caractères |
| `tables.spinCooldownSeconds` | Délai entre deux numéros sur une table, en secondes | `5` | 0 à 60 |
| `tables.historySize` | Nombre de derniers tours affichés dans l'historique | `1000` | 50 à 5 000 |
| `tables.maxSpins` | Tours maximum par table | `50000` | 1 000 à 200 000 |
| `tables.maxTablesPerUser` | Tables maximum par compte | `50` | 1 à 1 000 |
| `tables.maxMembers` | Membres maximum par table | `100` | 1 à 1 000 |
| `prediction.memory` | Mémoire des stratégies, en tours (voir plus bas) | `300` | 20 à 5 000 |
| `prediction.recentWindow` | Tours regardés par la stratégie « tendance récente » | `50` | 10 à 1 000 |
| `security.sessionDays` | Durée de connexion sans visite, en jours | `7` | 1 à 90 |
| `security.loginAttempts` | Mauvais mots de passe permis avant blocage | `8` | 3 à 50 |
| `security.joinAttempts` | Codes de partage faux permis avant blocage | `8` | 3 à 50 |
| `security.blockMinutes` | Durée du blocage, en minutes | `15` | 1 à 1 440 |
| `uploads.planMaxMB` | Taille maximum de l'image du plan, en Mo | `8` | 1 à 20 |
| `uploads.avatarMaxKB` | Taille maximum d'une photo de profil, en Ko | `512` | 64 à 4 096 |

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
| `/tables/<id>` | Une table, avec deux onglets dans la même page : Jeu et statistiques, Paramètres |
| `/rejoindre` et `/rejoindre/<code>` | Rejoindre une table avec son code de partage |
| `/utilisateurs` | Gestion des comptes (admin seulement) |
| `/reglages` | Réglages du site, enregistrés dans `config.json` (admin seulement) |
| `/compte` | Ton pseudo, ta photo et ton mot de passe |

Les onglets de l'en-tête sont de vraies pages, chacune avec son adresse. Les onglets d'une table (Jeu et statistiques, Paramètres) changent sans recharger la page, pour passer de l'un à l'autre instantanément ; le site se souvient du dernier onglet ouvert pour chaque table.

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
- 8 codes faux en 15 minutes bloquent les essais de ce compte pendant 15 minutes (réglable).

## Noter les numéros

- Un **clic gauche** sur un numéro du tapis l'ajoute. Les touches du clavier, dont la barre d'espace, n'ajoutent rien.
- Après chaque numéro, la table attend **5 secondes** (réglage `tables.spinCooldownSeconds`) avant d'en accepter un autre, quelle que soit la personne qui clique. Le tapis est grisé avec un compte à rebours.
- **Annuler le dernier** retire le dernier numéro et lève le délai, pour corriger une erreur de clic tout de suite.

## L'onglet « Jeu et statistiques »

- **À gauche** : le dernier numéro, le tapis, les 20 derniers numéros, puis l'**historique**.
- **À droite** : la prédiction du prochain tour, la justesse des prédictions, les stratégies testées, les séries, les numéros les plus sortis et les absents.

L'**historique** montre les 1 000 derniers tours (réglage `tables.historySize`), du plus récent au plus ancien :

| Colonne | Contenu |
|---|---|
| Tour | Numéro du tour sur la table (1, 2, 3…) |
| Heure | Heure à la seconde (la date apparaît au survol) |
| Numéro et couleur | Le numéro sorti et sa couleur |
| Couleur prédite avant | La couleur que le site prédisait juste avant ce tour, avec son pourcentage, et ✓ ou ✗ |
| Numéro prédit avant | Le numéro que le site prédisait, avec son pourcentage, et ✓ ou ✗ |
| Noté par | La personne qui a ajouté le numéro |

Les prédictions sont enregistrées avec chaque tour au moment où il est ajouté : l'historique montre ce que le site affichait vraiment, pas un calcul refait après coup. Des filtres montrent seulement les couleurs justes ou ratées, et le bouton **CSV** télécharge l'historique pour un tableur (séparateur `;`). Les tours notés avant cette version n'ont que la couleur et le numéro prédits, sans pourcentage.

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

### Plusieurs stratégies, notées sur chaque table

Pour la **couleur**, le site essaie six stratégies :

| Stratégie | Ce qu'elle prévoit |
|---|---|
| Hasard pur | Les chances réelles : 47,4 % rouge, 47,4 % noir, 5,3 % vert |
| Couleur dominante | La couleur qui sort le plus sur la table depuis le début |
| Tendance récente | La même chose sur les 50 derniers tours |
| Changement après une série | Ce qui a suivi, sur cette table, les séries de la même longueur que la série en cours |
| Suite d'une couleur | Ce qui sort après un rouge, après un noir, après un vert |
| Suite de deux couleurs | Ce qui sort après chaque paire de couleurs |

Pour le **numéro**, la chance de chaque couleur est multipliée par la part du numéro dans sa couleur, d'après quatre stratégies : hasard pur, numéros les plus sortis, numéros sortis récemment, et secteur de la roue (l'écart, sur la roue américaine, entre deux numéros qui se suivent).

Chaque stratégie est **rejouée tour par tour** sur tout l'historique de la table, sans jamais connaître le tour suivant. Le site note ce qu'elle avait prévu. Une stratégie gagne du poids quand elle prévoit bien, et en perd quand elle se trompe. Les derniers tours comptent le plus : un tour vieux de 300 tours (réglage `prediction.memory`) compte moitié moins. La prédiction affichée est la moyenne des stratégies, pondérée par ces poids. « Hasard pur » part avec la moitié du poids : une autre stratégie doit vraiment faire ses preuves pour le dépasser.

Le côté droit de l'onglet montre le poids de chaque stratégie, sa réussite sur la table, et un verdict :

- **Aucun avantage détecté** : aucune stratégie ne fait mieux que le hasard sur les derniers tours. C'est le cas normal d'une roulette équitable.
- **Avantage probable** (environ 20 contre 1) ou **net** (plus de 100 contre 1) : une stratégie prévoit mieux que le hasard, et la prédiction la suit.

Le modèle est gardé en mémoire pour chaque table : un nouveau numéro ne demande qu'un pas de calcul, même sur une table de 50 000 tours.

### Ce qu'on peut en attendre

Sur une roulette **équitable**, chaque tour est indépendant du précédent. Aucune méthode, quelle qu'elle soit, ne prévoit alors la couleur mieux que 47,4 % du temps ou le numéro mieux que 2,6 %. Le site ne peut pas faire mieux que ça : s'il le prétendait, il mentirait.

Il fait mieux que le hasard **seulement si le jeu a un vrai biais**. En simulation :

- un jeu qui fait changer la couleur 70 % du temps après une série est repéré en 200 à 800 tours, et la couleur prédite est alors juste environ 54 % du temps au lieu de 47 % ;
- avec 60 %, il faut 300 à 2 800 tours ;
- avec 55 %, l'effet est trop faible pour être repéré en 3 000 tours ;
- un numéro qui sort 3 fois plus souvent que les autres est repéré en 100 à 1 600 tours ;
- sur une roulette équitable, aucun faux avantage n'a été signalé (1 200 vérifications).

### Les séries d'erreurs

La meilleure couleur à jouer rate 20 fois sur 38 (52,6 %), car il y a aussi le vert. Rater **7 fois de suite** arrive donc en moyenne une fois tous les 190 tours environ. Sur 200 tours, il y a environ 66 % de chances de voir au moins une série de 7 erreurs d'affilée. Le site affiche la plus longue série d'erreurs de la table et la chance de la voir par pur hasard : si elle est faible (moins de 5 %), c'est signalé.

### Autres vérifications

- le **tableau des séries** : pour chaque longueur de série, combien de fois la couleur a changé, comparé aux 47,4 % d'une roulette équitable, avec un test statistique à 99 % ;
- le **test d'équité des numéros** (khi², à partir de 190 tours) ;
- la **justesse des prédictions** : couleur et numéro justes, comparés au hasard.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `server.js` | Serveur HTTP : pages, API, images, sécurité, démarrage |
| `config.json` | Réglages du site (modifiables depuis la page Réglages) |
| `lib/config.js` | Liste des réglages, limites, lecture et écriture de `config.json` |
| `lib/auth.js` | Mots de passe (scrypt), sessions, limite des tentatives |
| `lib/store.js` | Lecture et écriture de `data/db.json` et des images de `data/media/` |
| `lib/access.js` | Qui peut voir ou gérer une table, vue d'une table, modèle de prédiction gardé en mémoire |
| `lib/live.js` | Flux en direct (Server-Sent Events) : tables, plan, personnes en ligne |
| `lib/predict.js` | Stratégies de prédiction, analyse des tours, statistiques |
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
- le délai entre deux numéros, commun à toute la table, et levé par « Annuler le dernier » ;
- l'historique : prédiction enregistrée avec chaque tour, taille de l'historique, compression des grosses réponses ;
- les réglages : réservés à l'admin, valeurs hors limites refusées, `config.json` écrit, relu après une modification à la main, pages prévenues en direct ;
- le profil : pseudo unique, photo (format vérifié, taille limitée) ;
- le direct : plan mis à jour, numéro noté par une autre personne, liste des personnes en ligne, accès retiré ;
- les pages : redirection vers la connexion, onglets d'une table dans la même page, pages Utilisateurs et Réglages réservées à l'admin ;
- la sécurité : requêtes venues d'autres sites, accès aux fichiers hors du dossier public, limite des tentatives de connexion et des codes faux ;
- la prédiction : sur une roulette équitable, aucun faux avantage et « Hasard pur » garde le plus de poids ; un jeu qui fait changer la couleur après une série et un numéro favorisé doivent être détectés ; le calcul pas à pas donne le même résultat que le calcul complet ; la chance des séries d'erreurs est exacte.
