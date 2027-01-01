// GEBA - Service worker minimal.
// Il ne garde RIEN en mémoire : chaque page vient toujours du réseau, donc jamais d'ancienne version.
// Il sert seulement à rendre l'application installable sur l'écran d'accueil.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
