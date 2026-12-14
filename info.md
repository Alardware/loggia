# Loggia Dashboard

A Home Assistant dashboard that fills itself in.

Loggia reads the registries of your installation (areas, devices, entities) and
works out what it can show. No entity ID is written in the code: what you don't
have doesn't appear, and what you add later shows up without touching anything.

I built it for my own home, and I share it because it may serve yours. The rooms
come from your Home Assistant areas, the Energy view reads the native Energy
dashboard, and a view with nothing to show hides itself until the device exists.
Each Home Assistant account keeps its own settings on the server, so its views
and its theme follow it from one screen to another. Changing the configuration
of the house stays with Home Assistant administrators.

There is no telemetry, and no remote font or CDN: only the integration logos
come from brands.home-assistant.io, as in Home Assistant.

After installing: Settings → Devices & services → Add → Loggia. Nothing to copy
into `www/`, no YAML dashboard to write.

---

# Loggia Dashboard

Un tableau de bord Home Assistant qui se remplit tout seul.

Loggia lit les registres de votre installation (zones, appareils, entités) et
en déduit ce qu'il peut afficher. Aucun identifiant d'entité n'est écrit dans le
code : ce qui n'existe pas chez vous n'apparaît pas, et ce que vous ajoutez plus
tard apparaît sans rien toucher.

Je l'ai construit pour ma maison, et je le partage parce qu'il peut servir la
vôtre. Les pièces viennent de vos zones Home Assistant, la vue Énergie lit le
tableau de bord Énergie natif, et une vue sans rien à montrer se masque jusqu'au
jour où l'appareil existe. Chaque compte Home Assistant garde ses réglages sur
le serveur : ses vues et son thème le suivent d'un écran à l'autre. Changer la
configuration de la maison reste réservé aux administrateurs Home Assistant.

Ni télémétrie, ni police ou CDN distants (seuls les logos des intégrations
viennent de brands.home-assistant.io, comme dans Home Assistant).

Après installation : Paramètres → Appareils et services → Ajouter → Loggia.
Rien à copier dans `www/`, aucun tableau de bord YAML à écrire.
