"""Amis Silencio : invitations (QR code ou lien), demandes d'ami à accepter, code de secours.

Tout vit dans le dépôt GitHub des profils (privé, pour un cercle restreint). L'invitation contient l'adresse de ce
dépôt et la clé d'accès partagée : la personne invitée scanne, choisit un pseudo et un mot de passe, et c'est tout.
Limite connue et acceptée : toute personne invitée peut techniquement lire ou modifier les fichiers du dépôt ; la
partie privée de chaque profil (films cachés, critiques privées, clés) reste chiffrée par son mot de passe.

Amis : chacun garde dans son profil la liste des personnes qu'il accepte (profil.amis). Deux personnes sont amies
quand chacune a l'autre dans sa liste ; une seule des deux = une demande en attente. Un profil sans liste (les
anciens profils) accepte tout le monde, comme avant.
"""
import base64
import gzip
import json
import os
import re
import secrets
import time

import compte
import synchro as synchro_mod
from reseau import ErreurHTTP, HorsLigne
from stockage import chiffrer, dechiffrer


# ---------------------------------------------------------------- invitations
def encoder(d):
    return base64.urlsafe_b64encode(json.dumps(d, separators=(",", ":"), ensure_ascii=False).encode("utf-8")).decode("ascii").rstrip("=")


def decoder(code):
    code = re.sub(r"[^A-Za-z0-9_-]", "", (code or "").split("invitation?")[-1].split("#")[-1])
    try:
        d = json.loads(base64.urlsafe_b64decode(code + "=" * (-len(code) % 4)).decode("utf-8"))
    except (ValueError, TypeError):
        raise ValueError("Invitation illisible.") from None
    if not isinstance(d, dict) or not d.get("d") or not d.get("j"):
        raise ValueError("Invitation incomplète.")
    return d


def depot_du_code():
    """Le dépôt public du code de Silencio (sa page GitHub Pages porte la page d'invitation)."""
    return synchro_mod.depot_par_defaut() or "Laloyl-gif/Silencio"


def invitation(app):
    g = app.synchro.reglages
    if not g.get("depot") or not g.get("jeton"):
        raise ValueError("Règle d'abord la synchronisation (Réglages › Compte et amis).")
    nom = ((app.stock.doc or {}).get("profil") or {}).get("nom") or app.stock.pid
    code = encoder({"d": g["depot"], "b": g.get("branche") or "profils", "j": g["jeton"], "p": app.stock.pid, "n": nom})
    proprio, _, depot = depot_du_code().partition("/")
    return {"code": code, "qr": "silencio://invitation?" + code,
            "lien": f"https://{proprio.lower()}.github.io/{depot}/invitation.html#{code}", "nom": nom}


FICHIER_LOCAL = os.path.join(os.path.expanduser("~"), ".silencio", "cercle.json")


def ecrire_local(app):
    """v46 (PC) : le cercle est noté dans ~/.silencio/cercle.json, pour que Twin Picks, sur le même ordinateur, trouve
    les comptes Silencio tout seul (sans coller d'invitation). Le fichier ne quitte pas l'ordinateur."""
    try:
        code = invitation(app)["code"]
    except ValueError:
        return False
    try:
        ancien = open(FICHIER_LOCAL, encoding="utf-8").read()
    except OSError:
        ancien = ""
    contenu = json.dumps({"code": code, "maj": time.strftime("%Y-%m-%d %H:%M")}, ensure_ascii=False)
    if json.loads(ancien or "{}").get("code") == code:
        return True
    try:
        os.makedirs(os.path.dirname(FICHIER_LOCAL), exist_ok=True)
        with open(FICHIER_LOCAL, "w", encoding="utf-8") as f:
            f.write(contenu)
        return True
    except OSError:
        return False


def lire(app, code):
    d = decoder(code)
    g = app.synchro.reglages
    return {"inviteur": d.get("n") or d.get("p"), "pid": d.get("p"), "depot": d["d"],
            "connecte": compte.connecte(app.stock), "moi": app.stock.pid,
            "meme_depot": (g.get("depot") or "").lower() == d["d"].lower()}


def rejoindre(app, corps):
    """Avec une invitation : relie l'appareil au dépôt, crée le compte (ou s'y connecte), puis demande l'inviteur en ami."""
    d = decoder(corps.get("code"))
    app.reglages({"github": {"depot": d["d"], "branche": d.get("b") or "profils", "jeton": d["j"]}})
    mode = corps.get("mode") or "creer"
    if mode == "connexion":
        compte.connexion(app, corps)
    elif mode == "creer":
        pid = compte.creer(app, dict(corps, jeton_github=d["j"], garder_local=True))
        code = poser_secours(app, corps.get("mot_de_passe") or "")
        app._apres_compte()
        demander(app, d.get("p"))
        return {"ok": True, "pid": pid, "secours": code}
    app._apres_compte()
    demander(app, d.get("p"))
    return {"ok": True, "pid": app.stock.pid}


# ---------------------------------------------------------------- amis : demandes et acceptations
def liste_de(doc):
    """La liste des personnes qu'un profil accepte, ou None (ancien profil : il accepte tout le monde)."""
    l = ((doc or {}).get("profil") or {}).get("amis")
    return None if l is None else [x for x in l if isinstance(x, str)]


def demander(app, pid):
    """Ajoute pid à ma liste : une demande (ou l'acceptation, s'il m'avait déjà demandé)."""
    if not pid or pid == app.stock.pid:
        return
    mienne = liste_de(app.stock.doc) or []
    if pid not in mienne:
        app.stock.action("profil", {"champs": {"amis": mienne + [pid]}})
        app.synchro.demander(1)


def retirer(app, pid):
    mienne = liste_de(app.stock.doc)
    if mienne is None:                     # passage au système de demandes : on garde tous les autres
        mienne = [p for p in app.stock.amis if p != pid]
    app.stock.action("profil", {"champs": {"amis": [p for p in mienne if p != pid]}})
    app.synchro.demander(1)


def statut(app):
    """Pour chaque profil du dépôt : ami, demande reçue, demande envoyée ou simple membre du cercle."""
    moi, mienne = app.stock.pid, liste_de(app.stock.doc)
    res = {}
    for pid, doc in app.stock.amis.items():
        sienne = liste_de(doc)
        je = mienne is None or pid in mienne
        il = sienne is None or moi in sienne
        res[pid] = "ami" if je and il else "recue" if il and sienne is not None else "envoyee" if je else "cercle"
    return res


def mes_amis(app):
    st = statut(app)
    return {pid: doc for pid, doc in app.stock.amis.items() if st.get(pid) == "ami"}


def cercle(app):
    """Les autres profils du dépôt, en court, pour les demandes et la recherche par pseudo."""
    st = statut(app)
    return [{"pid": pid, "nom": ((doc.get("profil") or {}).get("nom") or pid), "photo": (doc.get("profil") or {}).get("photo_perso") or (doc.get("profil") or {}).get("photo", ""),
             "statut": st.get(pid, "cercle")} for pid, doc in app.stock.amis.items()]


# ---------------------------------------------------------------- code de secours (mot de passe oublié)
def _nouveau_code():
    alpha = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "-".join("".join(secrets.choice(alpha) for _ in range(4)) for _ in range(4))


def poser_secours(app, mot_de_passe=""):
    """Crée un code de secours : il ouvre la clé du compte (déposée chiffrée sur GitHub, fichier <id>.secours)."""
    stock, sy = app.stock, app.synchro
    if not compte.connecte(stock):
        raise ValueError("Pas de compte connecté.")
    if mot_de_passe and compte.deriver(stock.pid, mot_de_passe) != stock.appareil["compte"]["cle"]:
        raise ValueError("Mot de passe incorrect.")
    code = _nouveau_code()
    env = chiffrer({"cle": stock.appareil["compte"]["cle"], "t": time.time()}, compte.deriver(stock.pid, code.replace("-", "")), stock.pid)
    octets = gzip.compress(json.dumps(env).encode("utf-8"))
    try:
        sha = (sy._lister() or {}).get(f"{stock.pid}.secours")
        sy._ecrire(f"{stock.pid}.secours", octets, sha, "Silencio : code de secours")
    except (HorsLigne, ErreurHTTP) as e:
        raise ValueError("Pas d'Internet : le code de secours n'a pas pu être enregistré.") from e
    return code


def secours(app, corps):
    """Mot de passe oublié : identifiant + code de secours → nouveau mot de passe (et un nouveau code)."""
    stock, sy = app.stock, app.synchro
    pid = compte.valider_identifiant(corps.get("identifiant"))
    code = re.sub(r"[^A-Z0-9]", "", (corps.get("code") or "").upper())
    nouveau = compte.valider_mot_de_passe(corps.get("nouveau"))
    try:
        env = json.loads(gzip.decompress(sy._lire(f"{pid}.secours")).decode("utf-8"))
    except (HorsLigne, ErreurHTTP):
        raise ValueError("Pas de code de secours pour ce compte (ou pas d'Internet).") from None
    s = dechiffrer(env, compte.deriver(pid, code), pid)
    if not s or not s.get("cle"):
        time.sleep(1.5)
        raise ValueError("Code de secours incorrect.")
    # on se connecte avec l'ancienne clé, puis on change le mot de passe (la partie privée sera réécrite)
    try:
        fichiers = sy._lister()
        priv_env = json.loads(gzip.decompress(sy._lire(f"{pid}.prive")).decode("utf-8"))
    except (HorsLigne, ErreurHTTP):
        raise ValueError("Ce compte n'est pas encore en ligne (ou pas d'Internet) : réessaie dans une minute.") from None
    priv = dechiffrer(priv_env, s["cle"], pid)
    if priv is None:
        raise ValueError("Le code de secours est trop ancien pour ce compte.")
    pub = json.loads(gzip.decompress(sy._lire(f"{pid}.json.gz")).decode("utf-8")) if f"{pid}.json.gz" in fichiers else None
    distants = priv.pop("compte", None)
    from stockage import fusionner
    doc = fusionner(pub or {}, priv) if pub else priv
    doc["id"] = pid
    stock.choisir_profil(pid, (doc.get("profil") or {}).get("nom") or pid, doc=doc)
    stock.appareil["compte"] = {"id": pid, "cle": compte.deriver(pid, nouveau), "depuis": time.time()}
    stock.appareil["sync"] = {}
    compte.recevoir_secrets(stock, distants)
    stock.sauver_appareil()
    sy.demander(1)
    return {"ok": True, "secours": poser_secours(app)}
