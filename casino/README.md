# Casino : suivi de roulette américaine

Site web pour noter les numéros qui sortent sur une table de roulette américaine (0 et 00), à plusieurs, avec une prédiction de la couleur et du numéro du prochain tour.

- **Connexion obligatoire.** Un compte administrateur est créé au premier démarrage. Il ne peut pas être supprimé, et lui seul peut créer, réinitialiser et supprimer les comptes utilisateurs.
- **Tapis de roulette cliquable** et zone pour taper le dernier numéro sorti.
- **Prédiction de la couleur et du numéro** du prochain tour, avec le taux de réussite des prédictions passées.
- **Analyse des séries** : après une série de la même couleur, ce qui est vraiment sorti ensuite sur cette table.
- **Plusieurs tables**, partagées entre tous les comptes, mises à jour toutes les 3 secondes.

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

## Comptes

| | Admin | Utilisateur |
|---|---|---|
| Noter des tours, créer et renommer des tables | Oui | Oui |
| Annuler le dernier tour | Oui | Seulement s'il l'a ajouté |
| Vider ou supprimer une table | Oui | Non |
| Créer, réinitialiser, supprimer des comptes | Oui | Non |
| Peut être supprimé | Jamais | Par l'admin |

Un compte créé par l'admin reçoit un mot de passe provisoire : la personne doit le changer à sa première connexion.

## Comment la prédiction est calculée

Le code est dans `lib/predict.js`.

**Couleur.** Le calcul part des chances réelles de la roulette américaine : 47,4 % rouge, 47,4 % noir, 5,3 % vert. Puis :

1. **Série en cours.** Le site regarde, sur cette table, ce qui est sorti après toutes les séries de la même longueur que la série en cours (1, 2, 3… 6 ou plus de la même couleur). Si, après 3 rouges ou 3 noirs, la couleur a changé 70 % du temps, la prédiction penche vers l'autre couleur. S'il n'y a pas d'effet, elle reste à 50/50 entre rouge et noir.
2. **Penchant de la table.** Si une couleur sort plus que l'autre sur l'ensemble de la table, la prédiction en tient compte, très prudemment.
3. **Vert.** Il suit la fréquence du 0 et du 00 sur la table, en restant proche de 5,3 %.

Chaque fois, les données comptent d'autant plus qu'il y a de cas notés. Avec peu de tours, la prédiction reste proche des chances réelles, pour ne pas suivre un simple coup de hasard.

**Numéro.** Chance de la couleur prédite multipliée par la part de chaque numéro dans sa couleur, tirée vers 1 sur 38 tant qu'il y a peu de tours.

**Vérifications affichées par le site :**

- le **tableau des séries** : pour chaque longueur de série, combien de fois la couleur a changé, comparé aux 47,4 % d'une roulette équitable, avec un test statistique à 99 % ;
- le **test d'équité des numéros** (khi², à partir de 190 tours) ;
- le **taux de réussite des prédictions** : avant chaque tour ajouté, le site enregistre ce qu'il prédisait, puis compte ses réussites.

Sur une roulette équitable, chaque tour est indépendant : la prédiction restera vers 47 % et son taux de réussite aussi. Elle ne dépasse le hasard que si le jeu suit vraiment une règle, par exemple faire changer la couleur après une série.

## Tests

```bash
npm test
```

Les tests vérifient les comptes (admin non supprimable, mot de passe provisoire, droits), la protection contre les requêtes d'autres sites et les accès aux fichiers, et la prédiction. Pour la prédiction, un jeu simulé qui fait changer la couleur 70 % du temps après une série doit être détecté, et une roulette équitable ne doit pas l'être.
