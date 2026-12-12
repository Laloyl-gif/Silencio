"""Démarrage de Silencio sur Android (appelé par MainActivity).

1. Mise à jour : la dernière version de Silencio est téléchargée depuis le dépôt GitHub si elle a changé (hors ligne,
   on garde la dernière version téléchargée).
2. Le serveur de Silencio démarre sur le téléphone (127.0.0.1) ; l'application l'affiche en plein écran.
Ton profil, les caches et les affiches sont dans donnees/ : une mise à jour ne les efface jamais.
"""
import io
import json
import os
import shutil
import sys
import urllib.parse
import urllib.request
import zipfile

MESSAGE = "Démarrage…"
_URL = None
_APP = None


def message():
    return MESSAGE


def _dire(m):
    global MESSAGE
    MESSAGE = m


def _lire(url, delai):
    req = urllib.request.Request(url, headers={"User-Agent": "Silencio-Android"})
    with urllib.request.urlopen(req, timeout=delai) as r:
        return r.read()


def _derniere_version(depot):
    """Identifiant de la dernière version en ligne (le commit de main), ou None hors ligne."""
    try:
        return json.loads(_lire(f"https://api.github.com/repos/{depot}/commits/main", 8))["sha"]
    except Exception:  # noqa: BLE001
        pass
    try:
        return "v:" + _lire(f"https://raw.githubusercontent.com/{depot}/main/VERSION", 8).decode().strip()
    except Exception:  # noqa: BLE001
        return None


def _telecharger(depot, version, dest):
    ref = version if not version.startswith("v:") else "refs/heads/main"
    data = _lire(f"https://codeload.github.com/{depot}/zip/{ref}", 90)
    tmp = dest + ".tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        z.extractall(tmp)
    dossiers = [d for d in os.listdir(tmp) if os.path.isdir(os.path.join(tmp, d))]
    racine = os.path.join(tmp, dossiers[0]) if len(dossiers) == 1 else tmp
    shutil.rmtree(dest, ignore_errors=True)
    shutil.move(racine, dest)
    shutil.rmtree(tmp, ignore_errors=True)


def _version_installee(base):
    try:
        with open(os.path.join(base, "version.json"), encoding="utf-8") as f:
            return json.load(f).get("version")
    except (OSError, ValueError):
        return None


_PREPARATION = None


def preparer(base, depot):
    """En arrière-plan : si une nouvelle version est en ligne, elle est téléchargée à côté (code.pret), prête à
    remplacer l'ancienne au prochain démarrage, sans attendre le réseau."""
    global _PREPARATION
    import threading
    if not depot or (_PREPARATION and _PREPARATION.is_alive()):
        return

    def faire():
        try:
            version = _derniere_version(depot)
            pret = os.path.join(base, "code.pret")
            try:
                with open(os.path.join(base, "pret.json"), encoding="utf-8") as f:
                    deja = json.load(f).get("version")
            except (OSError, ValueError):
                deja = None
            if not version or version == _version_installee(base) or (deja == version and os.path.isdir(pret)):
                return
            _telecharger(depot, version, pret)
            with open(os.path.join(base, "pret.json"), "w", encoding="utf-8") as f:
                json.dump({"version": version}, f)
        except Exception:  # noqa: BLE001  (hors ligne : on réessaiera)
            pass
    _PREPARATION = threading.Thread(target=faire, daemon=True)
    _PREPARATION.start()


def mettre_a_jour(base, depot):
    """Démarrage rapide : on lance tout de suite la version déjà installée (en prenant d'abord la nouvelle si elle a
    été préparée en arrière-plan) ; la recherche de mise à jour se fait ensuite, sans faire attendre."""
    code = os.path.join(base, "code")
    present = os.path.isfile(os.path.join(code, "main.py"))
    pret, fpret = os.path.join(base, "code.pret"), os.path.join(base, "pret.json")
    if os.path.isfile(os.path.join(pret, "main.py")) and os.path.isfile(fpret):
        _dire("Installation de la nouvelle version…")
        try:
            with open(fpret, encoding="utf-8") as f:
                version = json.load(f).get("version")
            shutil.rmtree(code, ignore_errors=True)
            shutil.move(pret, code)
            with open(os.path.join(base, "version.json"), "w", encoding="utf-8") as f:
                json.dump({"version": version}, f)
            os.remove(fpret)
            present = True
        except (OSError, ValueError):
            pass
    if present:
        preparer(base, depot)
        return code
    if not depot:
        raise RuntimeError("Application construite sans adresse de dépôt : reconstruis-la avec GitHub Actions.")
    # première ouverture : il faut télécharger Silencio maintenant
    _dire("Téléchargement de Silencio…")
    version = _derniere_version(depot)
    if version is None:
        raise RuntimeError("Pas d'Internet : la première ouverture a besoin d'Internet pour télécharger Silencio.")
    _telecharger(depot, version, code)
    with open(os.path.join(base, "version.json"), "w", encoding="utf-8") as f:
        json.dump({"version": version}, f)
    return code


def a_mettre_a_jour(base, depot):
    """« 1 » si une nouvelle version est prête (téléchargée en arrière-plan) : l'appli redémarre alors toute seule,
    en un instant. Sinon on relance la préparation (elle ne fait rien si tout est à jour)."""
    if os.path.isfile(os.path.join(base, "code.pret", "main.py")) and os.path.isfile(os.path.join(base, "pret.json")):
        return "1"
    preparer(base, depot)
    return "0"


def nouvelle_appli(depot, numero):
    """L'adresse de la nouvelle application (APK) si GitHub en a construit une plus récente, sinon « »."""
    if not depot:
        return ""
    base = f"https://github.com/{depot}/releases/download/application"
    try:
        en_ligne = int(_lire(f"{base}/version.txt", 6).decode().strip())
    except Exception:  # noqa: BLE001
        return ""
    return f"{base}/silencio.apk" if en_ligne > int(numero) else ""


def demarrer(base, depot):
    """L'adresse de la page à afficher (le serveur de Silencio sur ce téléphone)."""
    global _URL, _APP
    if _URL:
        return _URL
    os.environ["SILENCIO_DONNEES"] = os.path.join(base, "donnees")
    os.environ["SILENCIO_DEPOT"] = depot or ""
    code = mettre_a_jour(base, depot)
    if code not in sys.path:
        sys.path.insert(0, code)
    os.chdir(code)
    _dire("Ouverture de Silencio…")
    import main
    res = main.demarrer_serveur()
    if res is None:
        raise RuntimeError("Impossible d'ouvrir Silencio (port local occupé).")
    _APP, port, _ = res
    _URL = f"http://127.0.0.1:{port}/"
    return _URL


def notifications(depuis):
    """Les notifications apparues depuis « depuis » (secondes), en JSON : [{titre, texte, lien, date}]."""
    if _APP is None:
        return "[]"
    try:
        return json.dumps([{k: n.get(k) for k in ("titre", "texte", "lien", "date")}
                           for n in _APP.notifs.nouvelles(float(depuis or 0))], ensure_ascii=False)
    except Exception:  # noqa: BLE001
        return "[]"


def lien_partage(texte):
    """Un lien IMDb, Letterboxd ou TMDB partagé (ou ouvert) vers Silencio : la page à ouvrir, ou « »."""
    import re
    texte = texte or ""
    # invitation d'un ami Silencio (QR code ou lien) : silencio://invitation?… ou …/invitation.html#…
    m = re.search(r"(?:silencio://invitation\?|/invitation(?:\.html)?[#?])(\S+)", texte)
    if m:
        return "#/invitation?d=" + urllib.parse.quote(m.group(1), safe="")
    m = re.search(r"https?://\S+", texte)
    if m and re.search(r"imdb\.com|letterboxd\.com|boxd\.it|themoviedb\.org", m.group(0)):
        return "#/ouvrir?url=" + urllib.parse.quote(m.group(0), safe="")
    m = re.search(r"(tt\d{6,10})", texte)
    if m:
        return "#/ouvrir?url=" + m.group(1)
    return ""