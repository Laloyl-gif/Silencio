"""Wikidata : les prix d'une personne, et les palmarès (Palme d'or, Oscars…) reliés aux identifiants TMDB."""
import hashlib
import os
import time

import config
from reseau import HorsLigne, requete
from stockage import ecrire_json, lire_json

DOSSIER = os.path.join(config.CACHE, "wikidata")


def _sparql(requete_sparql, ttl=30 * 86400):
    cle = hashlib.sha1(requete_sparql.encode()).hexdigest()
    f = os.path.join(DOSSIER, cle + ".json")
    cache = lire_json(f)
    if cache and time.time() - cache["t"] < ttl:
        return cache["d"]
    try:
        d = requete(config.WIKIDATA, params={"query": requete_sparql, "format": "json"},
                    entetes={"Accept": "application/sparql-results+json"}, delai=40)
    except HorsLigne:
        if cache:
            return cache["d"]
        raise
    lignes = [{k: v.get("value") for k, v in b.items()} for b in d.get("results", {}).get("bindings", [])]
    ecrire_json(f, {"t": time.time(), "d": lignes})
    return lignes


def prix_personne(tmdb_id):
    """[{prix, annee, oeuvre, cle, type}] : prix reçus (P166, type « gagne ») et nominations (P1411, « nomme ») de la
    personne de cet identifiant TMDB (P4985)."""
    q = f"""SELECT ?type ?prixLabel ?annee ?oeuvreLabel ?tmdbFilm ?tmdbSerie WHERE {{
  ?p wdt:P4985 "{int(tmdb_id)}" .
  {{ ?p p:P166 ?st . ?st ps:P166 ?prix . BIND("gagne" AS ?type) }} UNION {{ ?p p:P1411 ?st . ?st ps:P1411 ?prix . BIND("nomme" AS ?type) }}
  OPTIONAL {{ ?st pq:P585 ?date . BIND(YEAR(?date) AS ?annee) }}
  OPTIONAL {{ ?st pq:P1686 ?oeuvre . OPTIONAL {{ ?oeuvre wdt:P4947 ?tmdbFilm }} OPTIONAL {{ ?oeuvre wdt:P4983 ?tmdbSerie }} }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "fr,en" . }}
}} ORDER BY ?annee"""
    vus, res = set(), []
    for l in _sparql(q):
        cle = ("m:" + l["tmdbFilm"]) if l.get("tmdbFilm") else ("t:" + l["tmdbSerie"]) if l.get("tmdbSerie") else None
        k = (l.get("prixLabel"), l.get("annee"), cle)
        if k in vus:
            continue
        vus.add(k)
        res.append({"prix": l.get("prixLabel", ""), "annee": int(l["annee"]) if l.get("annee") else None,
                    "oeuvre": l.get("oeuvreLabel", ""), "cle": cle, "type": l.get("type") or "gagne"})
    gagnes = {(p["prix"], p["annee"]) for p in res if p["type"] == "gagne"}
    return [p for p in res if p["type"] == "gagne" or (p["prix"], p["annee"]) not in gagnes]


def palmares(code):
    """[{cle, annee, titre, real, laureats}] : les films qui ont reçu ce prix, avec leur identifiant TMDB. v50 : toutes les
    catégories (config.PRIX_TOUS) ; un prix remis à une personne (meilleur acteur…) est relié au film par « pour l'œuvre »."""
    libelle, noms, _cer = config.PRIX_TOUS.get(code) or (config.PRIX[code][0], [config.PRIX[code][1]], "")
    valeurs = " ".join('"' + n.replace('"', '\\"') + '"@en' for n in noms)
    q = f"""SELECT DISTINCT ?tmdb ?annee ?filmLabel ?realLabel ?quiLabel WHERE {{
  VALUES ?nom {{ {valeurs} }}
  ?prix rdfs:label|skos:altLabel ?nom .
  {{ ?film p:P166 ?st . ?st ps:P166 ?prix . }} UNION {{ ?qui p:P166 ?st . ?st ps:P166 ?prix ; pq:P1686 ?film . }}
  ?film wdt:P4947 ?tmdb .
  OPTIONAL {{ ?st pq:P585 ?date . BIND(YEAR(?date) AS ?annee) }}
  OPTIONAL {{ ?film wdt:P57 ?real }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "fr,en" . }}
}}"""
    res = {}
    for l in _sparql(q):
        cle = "m:" + l["tmdb"]
        a = int(l["annee"]) if l.get("annee") else None
        if cle not in res or (a and (res[cle]["annee"] or 9999) > a):
            ancien = res.get(cle) or {}
            res[cle] = {"cle": cle, "annee": a, "titre": l.get("filmLabel", ""), "real": ancien.get("real", []), "laureats": ancien.get("laureats", [])}
        r = l.get("realLabel")
        if r and not r.startswith("Q") and r not in res[cle]["real"]:      # le ou les réalisateurs
            res[cle]["real"].append(r)
        qui = l.get("quiLabel")
        if qui and not qui.startswith("Q") and qui not in res[cle]["laureats"]:   # la personne primée (acteur, chef op…)
            res[cle]["laureats"].append(qui)
    return {"code": code, "nom": libelle, "films": sorted(res.values(), key=lambda x: x["annee"] or 0)}


def nominations(code):
    """[{cle, annee, titre}] : les films nommés pour ce prix (gagnants compris)."""
    libelle, nom_en = config.PRIX[code]
    nom = nom_en.replace('"', '\\"')
    q = f"""SELECT DISTINCT ?tmdb ?annee WHERE {{
  ?prix rdfs:label "{nom}"@en .
  ?film p:P1411 ?st . ?st ps:P1411 ?prix .
  ?film wdt:P4947 ?tmdb .
  OPTIONAL {{ ?st pq:P585 ?date . BIND(YEAR(?date) AS ?annee) }}
}}"""
    return {"code": code, "films": [{"cle": "m:" + l["tmdb"]} for l in _sparql(q)]}


CEREMONIES = [   # (motif sur le nom anglais du prix, nom court affiché)
    (r"Academy Award|Oscar", "Oscars"), (r"C[ée]sar Award|C[ée]sar", "César"),
    (r"Cannes|Palme d|Camera d.Or|Cam[ée]ra d.or", "Cannes"), (r"Venice|Golden Lion|Silver Lion|Volpi", "Venise"),
    (r"Berlin|Golden Bear|Silver Bear", "Berlin"), (r"BAFTA|British Academy", "BAFTA"), (r"Golden Globe", "Golden Globes"),
]


def prix_film(cle):
    """{gagnes: [{prix, ceremonie, annee}], nominations: [...]} pour les 7 grandes cérémonies (Wikidata)."""
    import re as _re
    prop = "P4947" if cle.startswith("m:") else "P4983"
    q = f"""SELECT ?type ?prixFr ?prixEn ?annee ?quiLabel WHERE {{
  ?f wdt:{prop} "{int(cle[2:])}" .
  {{ ?f p:P166 ?st . ?st ps:P166 ?prix . BIND("gagne" AS ?type) }} UNION {{ ?f p:P1411 ?st . ?st ps:P1411 ?prix . BIND("nomme" AS ?type) }}
  OPTIONAL {{ ?st pq:P585 ?date . BIND(YEAR(?date) AS ?annee) }}
  OPTIONAL {{ ?prix rdfs:label ?prixFr . FILTER(LANG(?prixFr) = "fr") }}
  OPTIONAL {{ ?prix rdfs:label ?prixEn . FILTER(LANG(?prixEn) = "en") }}
  OPTIONAL {{ ?st pq:P1346 ?qui }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "fr,en" . ?qui rdfs:label ?quiLabel . }}
}}"""
    res = {"gagnes": [], "nominations": []}
    vus = {}
    for l in _sparql(q):
        en = l.get("prixEn") or l.get("prixFr") or ""
        cer = next((nom for motif, nom in CEREMONIES if _re.search(motif, en, _re.I)), None)
        if not cer:
            continue
        nom = l.get("prixFr") or en
        k = (l["type"], nom)
        qui = l.get("quiLabel") or ""
        if qui and _re.fullmatch(r"Q\d+", qui):
            qui = ""
        if k in vus:                                   # même prix : on ajoute le ou la lauréate
            if qui and qui not in vus[k]["qui"]:
                vus[k]["qui"].append(qui)
            continue
        e = {"prix": nom, "ceremonie": cer, "annee": int(l["annee"]) if l.get("annee") else None, "qui": [qui] if qui else []}
        vus[k] = e
        res["gagnes" if l["type"] == "gagne" else "nominations"].append(e)
    gagnes = {p["prix"] for p in res["gagnes"]}
    res["nominations"] = [p for p in res["nominations"] if p["prix"] not in gagnes]
    return res


def prix_personnes_film(cle):
    """{id TMDB de la personne: {gagnes: [...], nominations: [...]}} : qui a été primé ou nommé POUR ce film
    (Wikidata : prix reçu P166 / nomination P1411, avec le qualificatif « pour l'œuvre » P1686)."""
    import re as _re
    prop = "P4947" if cle.startswith("m:") else "P4983"
    q = f"""SELECT ?type ?pid ?prixFr ?prixEn ?annee WHERE {{
  ?f wdt:{prop} "{int(cle[2:])}" .
  {{ ?p p:P166 ?st . ?st ps:P166 ?prix ; pq:P1686 ?f . BIND("gagne" AS ?type) }}
  UNION {{ ?p p:P1411 ?st . ?st ps:P1411 ?prix ; pq:P1686 ?f . BIND("nomme" AS ?type) }}
  ?p wdt:P4985 ?pid .
  OPTIONAL {{ ?st pq:P585 ?date . BIND(YEAR(?date) AS ?annee) }}
  OPTIONAL {{ ?prix rdfs:label ?prixFr . FILTER(LANG(?prixFr) = "fr") }}
  OPTIONAL {{ ?prix rdfs:label ?prixEn . FILTER(LANG(?prixEn) = "en") }}
}}"""
    r = {}
    for l in _sparql(q):
        en = l.get("prixEn") or l.get("prixFr") or ""
        cer = next((nom for motif, nom in CEREMONIES if _re.search(motif, en, _re.I)), None)
        if not cer or not (l.get("pid") or "").isdigit():
            continue
        e = r.setdefault(l["pid"], {"gagnes": [], "nominations": []})
        p = {"prix": l.get("prixFr") or en, "ceremonie": cer, "annee": int(l["annee"]) if l.get("annee") else None}
        liste = e["gagnes" if l["type"] == "gagne" else "nominations"]
        if p not in liste:
            liste.append(p)
    for e in r.values():
        g = {p["prix"] for p in e["gagnes"]}
        e["nominations"] = [p for p in e["nominations"] if p["prix"] not in g]
    return r
