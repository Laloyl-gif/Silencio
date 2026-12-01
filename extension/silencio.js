/* Silencio Sync, sur la page de Silencio ouverte dans ce Firefox : quand tu ouvres la page d'un film, Silencio
   demande à l'extension d'aller lire tout de suite ce qu'en pensent les comptes que tu suis sur Letterboxd. */
(() => {
  const B = globalThis.browser;
  document.documentElement.dataset.silencioSync = "1";
  window.addEventListener("silencio-amis", () => { B.runtime.sendMessage({ type: "amis-maintenant" }).catch(() => {}); });
})();
