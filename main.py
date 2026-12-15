#!/usr/bin/env python3
"""Silencio : ton journal de films et de séries, tes stats, tes listes. Lance le serveur et ouvre le navigateur.

Lancement : python main.py      (aucune bibliothèque à installer : Python 3.9 ou plus suffit)
"""
import os
import sys
import threading
import time
import webbrowser
from http.server import ThreadingHTTPServer

import config
from serveur import App, fabriquer_handler


def demarrer_serveur():
    """Ouvre le serveur (sans bloquer) : (app, port, serveur) ou None si aucun port n'est libre."""
    app = App()
    serveur = None
    for port in range(config.PORT, config.PORT + 20):
        try:
            serveur = ThreadingHTTPServer(("127.0.0.1", port), fabriquer_handler(app))
            break
        except OSError:
            continue
    if serveur is None:
        return None
    serveur.daemon_threads = True
    app.port = port
    threading.Thread(target=serveur.serve_forever, daemon=True).start()
    app.demarrer()
    return app, port, serveur


def deja_lance():
    """v49 : Silencio tourne déjà (lancé au démarrage, ou double-clic en trop) ? On ouvre celui-là au lieu d'en lancer
    un second sur les mêmes données."""
    import json
    import urllib.request
    for port in range(config.PORT, config.PORT + 20):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/version", timeout=0.4) as r:
                if "v" in json.loads(r.read().decode("utf-8") or "{}"):
                    return f"http://127.0.0.1:{port}/"
        except Exception:  # noqa: BLE001
            continue
    return None


def ouvrir(url):
    """Linux : une vraie fenêtre d'application (Chromium, Chrome, Brave, Edge) si l'un d'eux est installé ;
    sinon le navigateur habituel."""
    if sys.platform.startswith("linux"):
        import shutil
        import subprocess
        for b in ("chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "brave-browser", "microsoft-edge"):
            if shutil.which(b):
                try:
                    subprocess.Popen([b, f"--app={url}", "--class=Silencio", "--name=Silencio"], stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL, start_new_session=True)
                    return
                except OSError:
                    break
    webbrowser.open(url)


def main():
    url = deja_lance() if "--serveur-seul" not in sys.argv else None
    if url:
        if not os.environ.get("SILENCIO_SANS_NAVIGATEUR"):
            ouvrir(url)
        return
    res = demarrer_serveur()
    if res is None:
        print("Impossible d'ouvrir un port local.")
        sys.exit(1)
    app, port, serveur = res
    url = f"http://127.0.0.1:{port}/"
    print("Silencio  —  No hay banda.")
    print("  " + url)
    print("  (Ctrl+C ou fermer cette fenetre pour quitter)")
    if not os.environ.get("SILENCIO_SANS_NAVIGATEUR") and "--serveur-seul" not in sys.argv:
        threading.Timer(0.6, ouvrir, args=(url,)).start()
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        serveur.shutdown()
        serveur.server_close()


if __name__ == "__main__":
    main()
