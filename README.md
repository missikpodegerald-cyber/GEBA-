# GEBA-
GEBA – A modern international social networking and messaging platform.

## Basculement du 01/01/2027
- La nouvelle version (Supabase) est à la racine : `https://geba-app.pages.dev/`.
- L'ancienne version (Firebase) est dans `ancien/` (cachée de Google).
- `/nouveau/...` redirige vers `/` (voir `_redirects`).
- **Retour en arrière :** le dernier état avant le changement est le commit `ac17be42a77e` (tag local `avant-basculement`, non envoyé à GitHub).
  Pour revenir : `git revert <commit du basculement>` puis `git push`, ou restaurer les fichiers depuis ce commit : `git checkout ac17be42a77e -- .`
