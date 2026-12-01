"""Remet d'aplomb les visionnages déjà saisis : noms de cinémas et de compagnons écrits de plusieurs façons (ou avec
des fautes de frappe) ramenés à tes cinémas et compagnons habituels."""
import difflib
import re
import unicodedata

CHAINES = {"pathe", "gaumont", "ugc", "mk2", "cgr", "kinepolis", "megarama", "cineville", "cinema", "cine", "le", "la",
           "les", "l", "de", "du", "des", "imax", "salle"}


def normal(t):
    t = unicodedata.normalize("NFD", str(t or "").lower())
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", t).strip()


def _proche(a, b, seuil=0.8):
    return a == b or (len(a) >= 4 and len(b) >= 4 and difflib.SequenceMatcher(None, a, b).ratio() >= seuil)


def cinema(nom, habituels):
    """Le nom habituel qui correspond à « nom » (fautes comprises), ou None."""
    n = normal(nom)
    if not n:
        return None
    mots = [m for m in n.split() if m not in CHAINES]
    for h in habituels:
        if normal(h) == n:
            return h
    meilleurs = []
    for h in habituels:
        mh = [m for m in normal(h).split() if m not in CHAINES]
        if mots:
            communs = sum(1 for m in mots if any(_proche(m, x) for x in mh))
            if communs and communs >= min(len(mots), len(mh)) * 0.5:
                meilleurs.append((communs / max(len(mots), len(mh), 1), h))
        else:                                   # seulement une chaîne (« Pathé ») : si un seul habituel en est un
            chaines = set(n.split()) & CHAINES - {"cinema", "cine", "le", "la", "les", "l", "de", "du", "des", "salle", "imax"}
            if chaines and chaines <= set(normal(h).split()):
                meilleurs.append((0.5, h))
    if len({h for _, h in meilleurs}) == 1:
        return meilleurs[0][1]
    meilleurs.sort(reverse=True)
    return meilleurs[0][1] if meilleurs and (len(meilleurs) == 1 or meilleurs[0][0] > meilleurs[1][0]) else None


def personne(nom, connus):
    n = normal(nom)
    for c in connus:
        if normal(c) == n:
            return c
    proches = [c for c in connus if _proche(n, normal(c), 0.88)]
    return proches[0] if len(proches) == 1 else None


def corrections(doc, habituels, connus, amis_ids=()):
    """{jid: champs corrigés} pour les visionnages à remettre d'aplomb."""
    r = {}
    for jid, e in (doc.get("journal") or {}).items():
        if e.get("x"):
            continue
        ch = {}
        ou = e.get("ou") or {}
        if ou.get("type") == "cinema" and ou.get("cinema"):
            c = cinema(ou["cinema"], habituels)
            if c and c != ou["cinema"]:
                ch["ou"] = dict(ou, cinema=c)
            if "imax" in normal(ou["cinema"]).split() and not e.get("imax"):
                ch["imax"] = True
        avec = e.get("avec") or []
        if avec:
            nouv = []
            for a in avec:
                if a in amis_ids:
                    nouv.append(a)
                    continue
                p = personne(a, connus)
                nouv.append(p or a.strip())
            nouv = list(dict.fromkeys(nouv))
            if nouv != avec:
                ch["avec"] = nouv
        if ch:
            r[jid] = ch
    return r
