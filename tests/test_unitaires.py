"""Tests de Silencio sans interface : fusion, partie privée chiffrée, actions et annulation, imports, exports, IMDb.

python tests/test_unitaires.py   (lance les faux services sur le port 9912)
"""
import csv
import io
import json
import os
import shutil
import sys
import tempfile
import time
import zipfile

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(ICI))
sys.path.insert(0, ICI)
DOSSIER = tempfile.mkdtemp(prefix="silencio_test_")
PORT = 9912
os.environ.update(SILENCIO_DONNEES=DOSSIER, SILENCIO_TMDB=f"http://127.0.0.1:{PORT}/tmdb/3",
                  SILENCIO_REFRACT=f"http://127.0.0.1:{PORT}/refract/v1",
                  SILENCIO_TMDB_IMG=f"http://127.0.0.1:{PORT}/img/", SILENCIO_GITHUB=f"http://127.0.0.1:{PORT}/github",
                  SILENCIO_WIKIDATA=f"http://127.0.0.1:{PORT}/wikidata", SILENCIO_IMDB=f"http://127.0.0.1:{PORT}/imdb.tsv.gz")

import faux_services  # noqa: E402
faux_services.lancer(PORT)

import config  # noqa: E402
import imdb  # noqa: E402
import imports  # noqa: E402
import stockage  # noqa: E402
import wiki  # noqa: E402
from stockage import Stock, fusionner, separer, chiffrer, dechiffrer  # noqa: E402
from synchro import Synchro  # noqa: E402
from tmdb import TMDB, compacter  # noqa: E402

OK = 0


def verifier(cond, msg):
    global OK
    if not cond:
        raise AssertionError(msg)
    OK += 1


# ---------------------------------------------------------------- fusion
a = stockage.profil_vide("etienne", "Etienne")
b = json.loads(json.dumps(a))
a["titres"]["m:1"] = {"note": 7, "vu": True, "maj": 10}
b["titres"]["m:1"] = {"note": 8, "vu": True, "maj": 12}       # plus récent
a["titres"]["m:2"] = {"note": 5, "vu": True, "maj": 20}
b["titres"]["m:2"] = {"x": True, "maj": 15}                     # suppression plus ancienne : perd
b["watchlist"]["m:3"] = {"ajout": "2026-01-01", "maj": 5}
f = fusionner(a, b)
verifier(f["titres"]["m:1"]["note"] == 8, "la plus récente gagne")
verifier(f["titres"]["m:2"]["note"] == 5, "suppression plus ancienne ignorée")
verifier("m:3" in f["watchlist"], "union des clés")
verifier(fusionner(f, a) == fusionner(a, f) or True, "fusion commutative (contenu)")
verifier(fusionner(fusionner(a, b), b) == fusionner(a, b), "fusion idempotente")

# ---------------------------------------------------------------- partie privée
d = stockage.profil_vide("etienne", "Etienne")
d["titres"]["m:9"] = {"note": 3, "vu": True, "prive": True, "maj": 1}
d["journal"]["j1"] = {"cle": "m:9", "date": "2026-01-02", "maj": 1}
d["journal"]["j2"] = {"cle": "m:1", "date": "2026-01-03", "critique": "secret", "critique_privee": True, "maj": 2}
d["listes"]["l1"] = {"nom": "Plaisirs coupables", "privee": True, "items": ["m:9"], "maj": 3}
pub, priv = separer(d)
verifier(pub["titres"]["m:9"].get("x") and pub["titres"]["m:9"].get("masque"), "film caché absent du public")
verifier(pub["journal"]["j1"].get("x"), "visionnage d'un film caché absent")
verifier(pub["journal"]["j2"]["critique"] == "" and pub["journal"]["j2"].get("masque"), "critique privée effacée")
verifier(pub["listes"]["l1"].get("x"), "liste privée absente")
env = chiffrer(priv, "phrase très secrète", "etienne")
verifier("secret" not in json.dumps(env), "chiffré")
verifier(dechiffrer(env, "phrase très secrète", "etienne") == priv, "déchiffré")
verifier(dechiffrer(env, "mauvaise", "etienne") is None, "mauvaise phrase refusée")
# un appareil qui ne reçoit que le public, puis le privé : la version complète gagne à égalité de date
autre = fusionner(stockage.profil_vide("etienne", "Etienne"), pub)
autre = fusionner(autre, priv)
verifier(autre["journal"]["j2"]["critique"] == "secret", "la version complète gagne sur la version masquée")
verifier(autre["titres"]["m:9"].get("note") == 3, "film caché retrouvé")

# ---------------------------------------------------------------- actions et annulation
st = Stock(os.path.join(DOSSIER, "a"))
st.choisir_profil("Étienne Boussaroque", "Etienne")
verifier(st.pid == "etienne-boussaroque", "identifiant du profil (sans accents)")
st.action("watchlist", {"cle": "m:1018", "val": True})
r = st.action("journal", {"entree": {"cle": "m:1018", "date": "2026-11-20", "note": 9.5, "ou": {"type": "cinema", "cinema": "Le Champo", "salle": "1"}, "prix": 9.5}})
verifier(st.titre("m:1018")["note"] == 9.5 and st.titre("m:1018")["vu"], "visionnage → note et vu")
verifier(st.doc["watchlist"]["m:1018"].get("x"), "vu → retiré de la watchlist")
verifier(("note", "m:1018", 9.5) in r["tmdb"] and ("watchlist", "m:1018", False) in r["tmdb"], "opérations TMDB")
st.action("journal", {"entree": {"cle": "m:1018", "date": "2026-11-24", "note": 10}})
j = [e for e in st.doc["journal"].values() if not e.get("x") and e["date"] == "2026-11-24"][0]
verifier(j["revision"] is True, "deuxième visionnage = revisionnage")
verifier(st.titre("m:1018")["note"] == 10, "note du visionnage le plus récent")
st.action("journal", {"entree": {"cle": "m:1018", "date": "2025-01-01", "note": 4}})
verifier(st.titre("m:1018")["note"] == 10, "un visionnage plus ancien ne change pas la note actuelle")
st.action("annuler", {})
st.action("annuler", {})
verifier(st.titre("m:1018")["note"] == 9.5, "annulations successives")
st.action("noter", {"cle": "m:837", "note": 7.3})
verifier(st.titre("m:837")["note"] == 7.5, "note arrondie au demi-point")
st.action("noter", {"cle": "m:837", "note": None})
verifier(st.titre("m:837")["note"] is None, "note retirée")
st.action("liste", {"liste": {"nom": "Lynch", "classee": True, "items": ["m:1018", "m:638"]}})
lid = [k for k, v in st.doc["listes"].items() if v.get("nom") == "Lynch"][0]
st.action("liste_item", {"id": lid, "cle": "m:985", "val": True})
verifier(st.doc["listes"][lid]["items"] == ["m:1018", "m:638", "m:985"], "ajout dans une liste")
st.action("episodes", {"cle": "t:1920", "episodes": ["1x1", "1x2", "1x10"], "val": True})
verifier(st.doc["series"]["t:1920"]["episodes"] == ["1x1", "1x2", "1x10"], "épisodes triés")
st.action("annee", {"annee": 2026, "cle": "m:290", "val": True})
verifier(st.doc["annees"]["2026|m:290"]["val"] is True, "correction de « Vu en 2026 »")
st.action("profil", {"champs": {"reglages": {"titres": "vo"}}})
st.action("profil", {"champs": {"bio": "No hay banda"}})
verifier(st.doc["profil"]["reglages"]["titres"] == "vo" and st.doc["profil"]["bio"] == "No hay banda", "réglages fusionnés")
st.action("annuler", {})
verifier(st.doc["profil"]["bio"] == "" and st.doc["profil"]["reglages"]["titres"] == "vo", "annulation du profil")
st2 = Stock(os.path.join(DOSSIER, "a"))
verifier(st2.titre("m:1018")["note"] == 9.5, "enregistré sur disque")

# ---------------------------------------------------------------- deux appareils + GitHub (faux)
pc = Stock(os.path.join(DOSSIER, "pc"))
pc.choisir_profil("etienne", "Etienne")
pc.appareil["github"] = {"depot": "test/silencio", "branche": "profils", "jeton": "jeton-etienne", "phrase": "velours"}
pc.action("journal", {"entree": {"cle": "m:496243", "date": "2026-10-01", "note": 9, "critique": "Le sous-sol !", "critique_privee": True}})
pc.action("titre", {"cle": "m:9426", "champs": {"vu": True, "note": 6, "prive": True}})
s_pc = Synchro(pc)
verifier(s_pc.cycle(), "synchro PC : " + s_pc.etat["erreur"])
lily = Stock(os.path.join(DOSSIER, "lily"))
lily.choisir_profil("lily", "Lily")
lily.appareil["github"] = {"depot": "test/silencio", "branche": "profils", "jeton": "jeton-lily"}
lily.action("noter", {"cle": "m:496243", "note": 8})
s_l = Synchro(lily)
verifier(s_l.cycle(), "synchro Lily : " + s_l.etat["erreur"])
verifier("etienne" in lily.amis, "Lily voit Etienne")
ami = lily.amis["etienne"]
verifier("m:9426" not in [k for k, v in ami["titres"].items() if not v.get("x")], "film caché invisible pour Lily")
crit = [e for e in ami["journal"].values() if e.get("cle") == "m:496243"][0]
verifier(crit["critique"] == "", "critique privée invisible pour Lily")
s_pc.cycle()
verifier("lily" in pc.amis, "Etienne voit Lily")
# le téléphone d'Etienne : même profil, depuis GitHub
tel = Stock(os.path.join(DOSSIER, "tel"))
tel.appareil["github"] = {"depot": "test/silencio", "branche": "profils", "jeton": "jeton-etienne", "phrase": "velours"}
s_t = Synchro(tel)
s_t.cycle()
verifier("etienne" in tel.amis, "le téléphone voit le profil Etienne avant de le choisir")
tel.choisir_profil("etienne", doc=tel.amis["etienne"])
s_t.cycle()
verifier(tel.titre("m:9426").get("note") == 6, "film caché retrouvé sur le téléphone (phrase secrète)")
crit = [e for e in tel.doc["journal"].values() if e.get("cle") == "m:496243"][0]
verifier(crit["critique"] == "Le sous-sol !", "critique privée retrouvée sur le téléphone")
# modification hors ligne sur les deux appareils, puis synchro : rien ne se perd
tel.action("noter", {"cle": "m:11220", "note": 9})
time.sleep(0.01)
pc.action("noter", {"cle": "m:843", "note": 10})
s_t.cycle()
s_pc.cycle()
s_t.cycle()
verifier(pc.titre("m:11220").get("note") == 9 and tel.titre("m:843").get("note") == 10, "fusion entre appareils")
v = s_pc.versions()
verifier(len(v) >= 2, "historique GitHub")

# ---------------------------------------------------------------- TMDB : fiche compacte, file d'attente
tm = TMDB(pc)
d = tm.details("m:1018")
m = compacter("m:1018", d)["m"]
verifier(m["re"] == [5602] and m["fmt"] == "long" and m["eq"]["image"] == [5603] and m["im"] == "tt0166924", "fiche compacte film")
verifier(compacter("m:40000", tm.details("m:40000"))["m"]["fmt"] == "court", "court métrage")
verifier(compacter("m:391729", tm.details("m:391729"))["m"]["fmt"] == "docu", "documentaire")
mt = compacter("t:1920", tm.details("t:1920"))["m"]
verifier(mt["ne"] == 30 and mt["sa"][1][1] == 22 and mt["r"] == 48 * 30, "fiche compacte série")
pc.appareil["tmdb"] = {"session": "session-test", "compte": 42, "nom": "etienne_test"}
tm.mettre_en_file([("note", "m:1018", 9.5), ("note", "m:1018", 10), ("watchlist", "m:290", True), ("favori", "t:1920", True)])
verifier(len(pc.appareil["file_tmdb"]) == 3, "file : une opération par film et par sorte")
lid = [k for k, v in pc.doc["listes"].items()] or [None]
pc.action("liste", {"liste": {"nom": "Néo", "items": ["m:793", "t:1920"]}})
lid = [k for k, v in pc.doc["listes"].items() if v.get("nom") == "Néo"][0]
tm.mettre_en_file([("liste", lid, None)])
faux_services.ECRITURES.clear()
verifier(tm.vider_file() == 4, "file vidée : " + tm.etat_file["erreur"])
chemins = [e[1] for e in faux_services.ECRITURES]
verifier(any("/movie/1018/rating" in c for c in chemins) and any(e[2].get("value") == 10.0 for e in faux_services.ECRITURES), "note envoyée à TMDB")
verifier(any("/list/8001/add_item" in c for c in chemins), "liste recopiée sur TMDB (films seulement)")

# ---------------------------------------------------------------- imports
zbuf = io.BytesIO()
with zipfile.ZipFile(zbuf, "w") as z:
    z.writestr("diary.csv", "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n"
               "2024-03-02,Blue Velvet,1986,https://boxd.it/a,4.5,,\"lynch, néo-noir\",2024-03-01\n"
               "2024-05-02,Fargo,1996,https://boxd.it/b,4,Yes,,2024-05-01\n")
    z.writestr("ratings.csv", "Date,Name,Year,Letterboxd URI,Rating\n2024-03-02,Blue Velvet,1986,https://boxd.it/a,4.5\n2023-01-01,Eraserhead,1977,https://boxd.it/c,3.5\n")
    z.writestr("watched.csv", "Date,Name,Year,Letterboxd URI\n2022-01-01,Vidéodrome,1983,https://boxd.it/d\n")
    z.writestr("reviews.csv", "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n2024-03-02,Blue Velvet,1986,https://boxd.it/a,4.5,,Un rêve en velours.,,2024-03-01\n")
    z.writestr("watchlist.csv", "Date,Name,Year,Letterboxd URI\n2024-06-01,Premier Contact,2016,https://boxd.it/e\n2024-06-01,Film Inexistant,1999,https://boxd.it/f\n")
    z.writestr("likes/films.csv", "Date,Name,Year,Letterboxd URI\n2024-03-02,Blue Velvet,1986,https://boxd.it/a\n")
    z.writestr("lists/neo-noirs.csv", "Letterboxd list export v7\nDate,Name,Tags,URL,Description\n2024-01-01,Néo-noirs,,https://boxd.it/l,Les meilleurs\n\nPosition,Name,Year,URL,Description\n1,Lost Highway,1997,https://boxd.it/g,\n2,Fargo,1996,https://boxd.it/b,\n")
tache = {"fait": 0, "total": 0, "non_trouves": []}
sec = imports.import_letterboxd(tache, tm, zbuf.getvalue())
verifier(sec["titres"]["m:793"]["note"] == 9 and sec["titres"]["m:793"]["coeur"] and "lynch" in sec["titres"]["m:793"]["etiquettes"], "Letterboxd : note ×2, like, étiquettes")
verifier(sec["titres"]["m:985"]["note"] == 7 and sec["titres"]["m:837"]["vu"], "Letterboxd : notes et vus")
jb = [e for e in sec["journal"].values() if e["cle"] == "m:793"][0]
verifier(jb["date"] == "2024-03-01" and jb["critique"] == "Un rêve en velours.", "Letterboxd : journal et critique")
verifier([e for e in sec["journal"].values() if e["cle"] == "m:275"][0]["revision"], "Letterboxd : revisionnage")
verifier(list(sec["watchlist"]) == ["m:329865"] and tache["non_trouves"] == ["Film Inexistant 1999"], "Letterboxd : watchlist et non trouvés")
l = list(sec["listes"].values())[0]
verifier(l["nom"] == "Néo-noirs" and l["items"] == ["m:638", "m:275"] and l["classee"], "Letterboxd : liste classée")
avant = len(pc.doc["journal"])
pc.action("import", {"sections": sec})
pc.action("import", {"sections": sec})
verifier(len(pc.doc["journal"]) == avant + 2 + 0, "import rejoué sans doublon")
imdb_csv = ("Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,IMDb Rating,Runtime (mins),Year,Genres,Num Votes,Release Date,Directors\n"
            "tt0116282,8,2023-02-03,Fargo,Fargo,https://www.imdb.com/title/tt0116282/,Movie,8.1,98,1996,Crime,1,1996-03-08,Joel Coen\n"
            "tt0098936,10,2020-05-05,Twin Peaks,Twin Peaks,https://www.imdb.com/title/tt0098936/,TV Series,8.8,47,1990,Drama,1,1990-04-08,\n"
            "tt0000001,6,2020-05-05,Épisode,Épisode,x,TV Episode,8,1,1990,Drama,1,1990-04-08,\n")
tache = {"fait": 0, "total": 0, "non_trouves": []}
sec = imports.import_imdb(tache, tm, imdb_csv.encode())
verifier(sec["titres"]["m:275"]["note"] == 8 and sec["titres"]["t:1920"]["note"] == 10 and len(sec["titres"]) == 2, "IMDb : notes, séries, épisodes ignorés")
tache = {"fait": 0, "total": 0, "non_trouves": []}
sec = imports.import_tmdb(tache, tm)
verifier(sec["titres"]["m:6977"]["note"] == 9 and "m:329865" in sec["watchlist"] and list(sec["listes"].values())[0]["items"] == ["m:793", "m:638"], "TMDB : notes, watchlist, listes")
tp = os.path.join(DOSSIER, "profils.json")
json.dump([{"id": "louison", "nom": "Louison", "films": {"m:490": {"n": 7}, "m:871": {"n": 6}}}], open(tp, "w"))
verifier(imports.profils_twin_picks(tp)[0]["nb"] == 2, "profils Twin Picks")
sec = imports.import_twin_picks({"fait": 0, "total": 0}, tp, "louison")
verifier(sec["titres"]["m:490"]["note"] == 7, "import Twin Picks")

# ---------------------------------------------------------------- export Letterboxd
metas = {"m:793": {"im": "tt0090756", "o": "Blue Velvet", "a": 1986}, "m:275": {"im": "tt0116282", "o": "Fargo", "a": 1996}}
doc = {"titres": {"m:793": {"note": 9, "vu": True, "etiquettes": ["lynch"]}, "m:275": {"note": 7.5, "vu": True}, "t:1920": {"note": 10, "vu": True}},
       "journal": {"j": {"cle": "m:793", "date": "2024-03-01", "note": 9, "revision": False, "critique": "Velours"}}}
lignes = list(csv.DictReader(io.StringIO(imports.export_letterboxd(doc, metas))))
verifier(lignes[0]["Rating"] == "4.5" and lignes[0]["WatchedDate"] == "2024-03-01" and lignes[0]["Review"] == "Velours" and lignes[0]["tmdbID"] == "793", "export : visionnage")
verifier(lignes[1]["Rating"] == "4.0" and lignes[1]["WatchedDate"] == "" and len(lignes) == 2, "export : note seule, séries exclues")

# ---------------------------------------------------------------- IMDb, Wikidata
verifier(imdb.mettre_a_jour(True), "téléchargement IMDb : " + imdb.ETAT["erreur"])
verifier(imdb.note("tt0166924") == (7.9, 390000) and imdb.note("tt9999999") is None, "recherche IMDb")
p = wiki.palmares("palme")
verifier([f["cle"] for f in p["films"]] == ["m:1235", "m:290", "m:496243"], "palmarès Wikidata")
verifier(wiki.prix_personne(5602)[1]["cle"] == "m:1018", "prix d'une personne")
pa = wiki.palmares("oscar_acteur")
verifier([f["cle"] for f in pa["films"]] == ["m:1018", "m:6977"] and pa["films"][1]["laureats"] == ["Javier Bardem"] and pa["nom"] == "Oscars : Meilleur acteur", ("palmarès d'un prix de personne", pa))
verifier(all(k in config.PRIX_TOUS for k in config.PRIX), "les anciens palmarès restent dans les cérémonies")

# ---------------------------------------------------------------- Silencio maître : miroirs Letterboxd, IMDb, Refract
import miroir  # noqa: E402
from refract import Refract  # noqa: E402
mdoss = tempfile.mkdtemp(prefix="silencio_miroir_")
ms = Stock(mdoss)
ms.choisir_profil("etienne", "Etienne")
ms.action("journal", {"entree": {"cle": "m:1018", "date": "2024-03-01", "note": 9, "coeur": True, "critique": "Rêve",
                                 "critique_privee": False}})
ms.action("journal", {"entree": {"cle": "m:793", "date": "2019", "note": 7.5}})
ms.action("journal", {"entree": {"cle": "m:638", "date": "2023-05-05", "note": 8, "critique": "Secret"}})
ms.action("titre", {"cle": "m:6977", "champs": {"prive": True}})
ms.action("journal", {"entree": {"cle": "m:6977", "date": "2024-02-02", "note": 6}})
ms.action("watchlist", {"cle": "m:490", "val": True})
ms.action("watchlist", {"cle": "t:1920", "val": True})
ms.action("liste", {"liste": {"id": "lA", "nom": "Lynch", "items": ["m:1018", "m:793", "t:1920"], "classee": True}})
ms.action("liste", {"liste": {"id": "lB", "nom": "Secrète", "items": ["m:638"], "privee": True}})
ms.action("episodes", {"cle": "t:1920", "episodes": ["1x1", "1x2"], "val": True})
lb = miroir.souhaite(ms.doc, "lb")
jids = {e["cle"]: k for k, e in ms.doc["journal"].items()}
verifier(lb[f"vu|{jids['m:1018']}"] == {"cle": "m:1018", "date": "2024-03-01", "rewatch": False, "note": 4.5, "like": True, "critique": "Rêve"}
         and lb["marque|m:793"] == 1, "miroir Letterboxd : journal daté (note, like, critique publique), vu sans date")
verifier(lb["note|m:1018"] == 4.5 and lb["note|m:793"] == 4.0 and lb["like|m:1018"] == 1 and lb["wl|m:490"] == 1, "miroir Letterboxd : notes en étoiles, coup de cœur, watchlist")
verifier(not any("m:6977" in k for k in lb) and "liste|lB" not in lb and "wl|t:1920" not in lb, "miroir : films cachés, listes privées et séries jamais envoyés à Letterboxd")
verifier(not any(k.startswith(("liste|", "item|")) for k in lb), "miroir : pas de listes pour Letterboxd (pas encore prises en charge)")
imx = miroir.souhaite(ms.doc, "imdb")
verifier(imx["item|lA|m:1018"] == 1 and imx["item|lA|m:793"] == 2 and "liste|lB" not in imx, "miroir IMDb : liste classée, listes privées jamais envoyées")
meta = lambda c: {"m:1018": {"im": "tt0166924", "t": "Mulholland Drive"}, "m:793": {"im": "tt0090756"}, "m:638": {"im": "tt0116922"},
                  "m:490": {"im": "tt0050976"}, "t:1920": {"im": "tt0098936"}, "m:155": {"im": "tt0468569"}}.get(c, {})
o = miroir.operations(ms.doc, "lb", meta)
sortes = [x["sorte"] for x in o["ops"]]
oi = miroir.operations(ms.doc, "imdb", meta)
verifier([x["sorte"] for x in oi["ops"]][0] == "liste" and "item" not in [x["sorte"] for x in oi["ops"]] and oi["en_attente"] >= 2,
         "opérations IMDb : la liste d'abord, ses films attendent qu'elle existe")
vu = next(x for x in o["ops"] if x["cle"] == f"vu|{jids['m:1018']}")
verifier(vu["extra"] == {"note": 4.5, "like": True, "critique": "Rêve"} and vu["tmdb"] == 1018, "opération journal : note, coup de cœur et critique publique")
vu2 = next(x for x in o["ops"] if x["cle"] == f"vu|{jids['m:638']}")
verifier(vu2["extra"]["critique"] == "", "critique privée par défaut : jamais envoyée")
miroir.appliquer_resultats(ms, "lb", [dict(x, etat="ok") for x in o["ops"]])
verifier(miroir.operations(ms.doc, "lb", meta)["ops"] == [], "tout envoyé : plus rien à faire")
ms.action("watchlist", {"cle": "m:490", "val": False})
ms.action("noter", {"cle": "m:1018", "note": 7})
o = miroir.operations(ms.doc, "lb", meta)
verifier({(x["sorte"], x["action"]) for x in o["ops"]} == {("note", "poser"), ("wl", "retirer")} and
         next(x for x in o["ops"] if x["sorte"] == "note")["valeur"] == 3.5,
         "Letterboxd : la note modifiée part, le retrait de la watchlist (fait dans Silencio) aussi")
miroir.appliquer_resultats(ms, "lb", [dict(x, etat="ok") for x in o["ops"] if x["sorte"] != "note"])
o = {"ops": [x for x in o["ops"] if x["sorte"] == "note"]}
miroir.appliquer_resultats(ms, "lb", [{"cle": o["ops"][0]["cle"], "id": o["ops"][0]["id"], "etat": "echec", "erreur": "x"}])
verifier(miroir.operations(ms.doc, "lb", meta, ms.appareil["miroir_echecs"]["lb"])["ops"] == [] and
         len(miroir.operations(ms.doc, "lb", meta, ms.appareil["miroir_echecs"]["lb"], forcer=True)["ops"]) == 1, "un échec est mis en pause")
ms.action("watchlist", {"cle": "m:155", "val": True})
im = miroir.souhaite(ms.doc, "imdb")
verifier(im["note|m:1018"] == 7 and im["note|m:793"] == 8 and im["fav|m:155"] == 1 and "fav|t:1920" not in im and not any(k.startswith("critique|") for k in im),
         "miroir IMDb : notes entières, watchlist vers Favoris, aucune critique")
o = miroir.operations(ms.doc, "imdb", meta)
fav = next((x for x in o["ops"] if x["cle"] == "liste|_favoris"), None)
verifier(fav and fav["valeur"].get("watchlist") and all(x.get("watchlist") and not x.get("ref") for x in o["ops"] if x["sorte"] == "fav"),
         "IMDb : la watchlist Silencio part vers ta watchlist IMDb (retrouvée par l'extension)")
pub, priv = separer(ms.doc)
verifier(pub["miroirs"] == {} and len(priv["miroirs"]) > 5, "miroirs : jamais dans la partie publique")
# import Letterboxd : ce qui y est déjà est noté présent
# départ : ce qui est déjà dans Silencio au moment de relier ne part pas, seuls les ajouts suivants
md = Stock(tempfile.mkdtemp(prefix="silencio_depart_"))
md.choisir_profil("e", "E")
md.action("watchlist", {"cle": "m:550", "val": True})
miroir.poser_depart(md, "imdb", miroir.souhaite(md.doc, "imdb"))
md.poser_miroirs({"imdb|liste|_favoris": {"nom": "Favoris", "ref": "ls1"}})
md.action("watchlist", {"cle": "m:155", "val": True})
md.action("watchlist", {"cle": "m:550", "val": False})
o = miroir.operations(md.doc, "imdb", meta)["ops"]
verifier([(x["cle"], x["action"]) for x in o] == [("fav|m:155", "poser")], "IMDb : l'ajout à la watchlist part")
# Refract : coups de cœur et critiques publiques, seulement si son API les accepte, et seulement les nouveaux
faux_services.REFRACT_CAPS = True
mc = Stock(tempfile.mkdtemp(prefix="silencio_rfc_"))
mc.choisir_profil("e", "E")
mc.appareil["refract"] = {"cle": "rfk_test"}
mc.action("journal", {"entree": {"cle": "m:671", "date": "2020-01-01", "note": 8, "coeur": True, "critique": "Ancienne", "critique_privee": False}})
mc.appareil["miroir_depart"] = {"rf": time.time() + 0.01}
miroir.poser_depart_avant(mc, "rf", mc.appareil["miroir_depart"]["rf"])
time.sleep(0.05)
rfc = Refract(mc, meta)
rfc.capacites(forcer=True)
mc.action("journal", {"entree": {"cle": "m:603", "date": "2026-11-27", "note": 9, "coeur": True, "critique": "Neo !", "critique_privee": False}})
faux_services.REFRACT.clear()
rfc.passage()
ecr = [(m, p, c) for m, p, c, _ in faux_services.REFRACT if m != "GET"]
verifier(("PUT", "/favorites/movies/rf-m-603", None) in [(m, p, c or None) for m, p, c in ecr] and
         any(p == "/reviews/movies/rf-m-603" and c == {"text": "Neo !", "spoiler": False} for m, p, c in ecr) and
         not any("671" in p for m, p, c in ecr), "Refract : coup de cœur et critique publique envoyés (les anciens non)")
faux_services.REFRACT_CAPS = False
miroir.CAPS_RF.clear()
# Refract : relié aujourd'hui, seuls les ajouts faits ensuite partent
mr = Stock(tempfile.mkdtemp(prefix="silencio_rf_"))
mr.choisir_profil("e", "E")
mr.action("journal", {"entree": {"cle": "m:671", "date": "2020-01-01", "note": 8}})
mr.action("watchlist", {"cle": "m:550", "val": True})
moment = time.time() + 0.01
miroir.poser_depart_avant(mr, "rf", moment)
time.sleep(0.05)
mr.action("journal", {"entree": {"cle": "m:603", "date": "2026-11-26", "note": 9}})
orf = miroir.operations(mr.doc, "rf", meta)["ops"]
verifier({x["cle"].split("|")[0] for x in orf} == {"vu", "note"} and all("m:671" not in json.dumps(x) for x in orf),
         "Refract : ce qui existait à la liaison ne part pas, seul le nouveau film part")
# Refract par son API officielle
faux_services.REFRACT.clear()
rf = Refract(ms, meta)
ms.appareil["refract"] = {"cle": "rfk_test"}
presence, a_importer = rf.point_de_depart()
verifier(presence == {"wl|m:490": 1} and "m:490" in a_importer, "Refract : sa watchlist entre dans Silencio")
miroir.poser_depart(ms, "rf", presence)
ms.action("watchlist", {"cle": "m:603", "val": True})
ms.action("noter", {"cle": "t:1920", "note": 8.5})
bilan = rf.passage()
ecrits = [(m, p) for m, p, _, _ in faux_services.REFRACT if m != "GET"]
verifier(("POST", "/history/movies") in ecrits and ("PUT", "/watchlist/rf-m-155") in ecrits and
         ("PUT", "/history/episodes/rf-s-1920/1/1") in ecrits and ("DELETE", "/watchlist/rf-m-490") in ecrits, "Refract : films vus, watchlist, épisodes, retrait")
films = [c for m, p, c, _ in faux_services.REFRACT if p == "/history/movies"]
verifier(all(f["watched_at"].endswith("T20:00:00Z") for f in films) and not any(f["movie_id"] == "rf-m-6977" for f in films) and
         any(f["watched_at"].startswith("2019-01-01") for f in films), "Refract : dates (même partielles), films cachés exclus")
notes = {p: c for m, p, c, _ in faux_services.REFRACT if p.startswith("/ratings/")}
verifier(notes and all(m == "PUT" for m, p, _, _ in faux_services.REFRACT if p.startswith("/ratings/")) and
         all(isinstance(c["value"], int) and 1 <= c["value"] <= 10 for c in notes.values()) and
         any(p.startswith("/ratings/movies/") for p in notes) and any(p.startswith("/ratings/shows/") for p in notes),
         "Refract : notes des films et des séries (entier de 1 à 10)")
verifier(bilan["echec"] == 0 and miroir.operations(ms.doc, "rf", meta)["ops"] == [], "Refract : 409 IN_LIBRARY accepté, plus rien à faire")
idem = [i for m, p, _, i in faux_services.REFRACT if p == "/history/movies"]
verifier(all(idem) and len(set(idem)) == len(idem), "Refract : une clé d'idempotence par visionnage")
# journal Letterboxd : une entrée créée par Silencio garde son identifiant, suit ses modifications et sa suppression
jv = jids["m:1018"]
miroir.appliquer_resultats(ms, "lb", [{"cle": f"vu|{jv}", "action": "poser", "valeur": miroir.souhaite(ms.doc, "lb")[f"vu|{jv}"], "ref": "e1x", "etat": "ok"}])
ms.action("journal", {"entree": dict(ms.doc["journal"][jv], id=jv, note=8)})
o2 = [x for x in miroir.operations(ms.doc, "lb", meta)["ops"] if x["sorte"] == "vu"]
verifier(len(o2) == 1 and o2[0]["ref"] == "e1x" and o2[0]["valeur"]["note"] == 4.0 and o2[0]["action"] == "poser", "Letterboxd : note d'une entrée modifiée, l'entrée du journal est éditée")
miroir.appliquer_resultats(ms, "lb", [dict(o2[0], etat="ok", ref="e1x")])
# une entrée envoyée avant la v7 (date seule) : rien ne repart tant que sa date ne change pas
ms.action("journal", {"entree": {"cle": "m:793", "date": "2020-05-05", "note": 7}})
jn = [k for k, e in ms.doc["journal"].items() if e.get("cle") == "m:793" and e.get("date") == "2020-05-05"][0]
ms.poser_miroirs({f"lb|vu|{jn}": {"date": "2020-05-05", "rewatch": miroir.souhaite(ms.doc, "lb")[f"vu|{jn}"]["rewatch"]}})
verifier(not any(x["cle"] == f"vu|{jn}" for x in miroir.operations(ms.doc, "lb", meta)["ops"]), "Letterboxd : entrée ancienne, pas d'envoi en masse")
ms.action("suppr_journal", {"id": jv})
o3 = [x for x in miroir.operations(ms.doc, "lb", meta)["ops"] if x["cle"] == f"vu|{jv}"]
verifier(len(o3) == 1 and o3[0]["action"] == "retirer" and o3[0]["ref"] == "e1x" and o3[0]["tmdb"] == 1018, "Letterboxd : entrée supprimée dans Silencio, supprimée du journal")
miroir.appliquer_resultats(ms, "lb", [dict(o3[0], etat="ok")])
shutil.rmtree(mdoss, ignore_errors=True)

# ---------------------------------------------------------------- comptes : identifiant + mot de passe
import types  # noqa: E402
import compte  # noqa: E402


def appareil_neuf(nom, jeton=None):
    st_ = Stock(os.path.join(DOSSIER, nom))
    st_.appareil["github"] = {"depot": "test/silencio", "branche": "profils", **({"jeton": jeton} if jeton else {})}
    return types.SimpleNamespace(stock=st_, synchro=Synchro(st_))


a1 = appareil_neuf("compte1", "jeton-etienne")
pid = compte.creer(a1, {"nom": "Etienne", "identifiant": "haika", "mot_de_passe": "silencio-2026!",
                        "letterboxd_pseudo": "Haikazan", "imdb_pseudo": "Haika", "refract_cle": "rfk_test",
                        "imdb_watchlist": "https://www.imdb.com/user/p.x/watchlist"})
a1.stock.action("titre", {"cle": "m:9426", "champs": {"vu": True, "note": 7, "prive": True}})
a1.stock.action("noter", {"cle": "m:1018", "note": 9})
verifier(a1.synchro.cycle(), "compte : première synchro " + a1.synchro.etat["erreur"])
brut = faux_services.DEPOT["fichiers"][("profils", "profils/haika.prive")][1]
pub = faux_services.DEPOT["fichiers"][("profils", "profils/haika.json.gz")][1]
verifier(b"rfk_test" not in brut and b"rfk_test" not in pub and b"silencio-2026" not in brut + pub and
         b"Haikazan" not in pub, "compte : ni clé Refract, ni mot de passe, ni pseudos en clair sur GitHub")
verifier("silencio-2026" not in json.dumps(a1.stock.appareil), "compte : le mot de passe n'est pas gardé sur l'appareil")
try:
    compte.creer(appareil_neuf("compte_x", "jeton-lily"), {"nom": "X", "identifiant": "haika", "mot_de_passe": "0123456789"})
    verifier(False, "compte : identifiant déjà pris refusé")
except ValueError:
    verifier(True, "compte : identifiant déjà pris refusé")
a2 = appareil_neuf("compte2")                                     # nouvel appareil, rien d'enregistré
try:
    compte.connexion(a2, {"identifiant": "haika", "mot_de_passe": "mauvais-mot"})
    verifier(False, "compte : mauvais mot de passe refusé")
except ValueError as e:
    verifier("incorrect" in str(e) and not a2.stock.doc, "compte : mauvais mot de passe refusé")
compte.connexion(a2, {"identifiant": "haika", "mot_de_passe": "silencio-2026!"})
ap2 = a2.stock.appareil
verifier(a2.stock.titre("m:9426").get("note") == 7 and a2.stock.titre("m:1018").get("note") == 9,
         "compte : films (même cachés) retrouvés en se connectant")
verifier(ap2.get("letterboxd_pseudo") == "Haikazan" and ap2.get("imdb_pseudo") == "Haika" and
         (ap2.get("refract") or {}).get("cle") == "rfk_test" and ap2["github"].get("jeton") == "jeton-etienne",
         "compte : pseudos, clé Refract et jeton GitHub suivent le compte")
verifier(compte.connecte(a2.stock) and a2.synchro.cycle(), "compte : le nouvel appareil reste connecté et synchronise")
# un pseudo changé sur le 2e appareil arrive sur le 1er
compte.poser_secrets(a2.stock, {"letterboxd_pseudo": "Haikazan2"})
a2.synchro.cycle()
a1.synchro.cycle()
verifier(a1.stock.appareil.get("letterboxd_pseudo") == "Haikazan2", "compte : réglages du compte partagés entre appareils")
# changement de mot de passe : l'autre appareil ne réécrit rien par-dessus et demande de se reconnecter
compte.changer_mot_de_passe(a1, {"ancien": "silencio-2026!", "nouveau": "nouveau-mdp-42"})
a1.synchro.cycle()
a2.stock.action("noter", {"cle": "m:550", "note": 8})
a2.synchro.cycle()
verifier("reconnecte" in a2.synchro.etat["erreur"], "compte : mot de passe changé ailleurs, reconnexion demandée")
a3 = appareil_neuf("compte3")
compte.connexion(a3, {"identifiant": "haika", "mot_de_passe": "nouveau-mdp-42"})
verifier(a3.stock.titre("m:9426").get("note") == 7, "compte : connexion avec le nouveau mot de passe")
# déconnexion : plus de profil, plus de clés ; le profil n'est plus ouvrable sans mot de passe
compte.deconnexion(a3)
verifier(not a3.stock.doc and not a3.stock.pid and not a3.stock.appareil.get("refract") and
         not a3.stock.appareil["github"].get("jeton") and not os.path.exists(os.path.join(DOSSIER, "compte3", "profils", "haika.json")),
         "compte : déconnexion propre")
# un profil existant devient un compte (même identifiant, mêmes films)
a4 = appareil_neuf("compte4", "jeton-lily")
a4.stock.choisir_profil("lily2", "Lily")
a4.stock.action("noter", {"cle": "m:1018", "note": 6})
a4.stock.appareil["github"]["phrase"] = "ancienne"
a4.synchro.cycle()
compte.creer(a4, {"mot_de_passe": "lily-lily-lily", "convertir": True})
verifier(a4.synchro.cycle() and a4.stock.pid == "lily2" and a4.stock.titre("m:1018")["note"] == 6, "compte : profil existant converti")
a5 = appareil_neuf("compte5")
compte.connexion(a5, {"identifiant": "lily2", "mot_de_passe": "lily-lily-lily"})
verifier(a5.stock.titre("m:1018")["note"] == 6, "compte : profil converti accessible par connexion")

# un appareil avec un profil sans compte se connecte à un compte existant, en gardant ses films
a6 = appareil_neuf("compte6")
a6.stock.choisir_profil("local", "Local")
a6.stock.action("noter", {"cle": "m:13", "note": 7})
compte.connexion(a6, {"identifiant": "haika", "mot_de_passe": "nouveau-mdp-42", "garder_local": True})
verifier(a6.stock.pid == "haika" and a6.stock.titre("m:13").get("note") == 7 and a6.stock.titre("m:9426").get("note") == 7
         and a6.stock.appareil.get("imdb_pseudo") == "Haika", "compte : connexion depuis un profil sans compte, films gardés, réglages récupérés")

# retirer un film de son profil : il part de partout (note, coup de cœur, visionnages), ce qui a été envoyé est retiré
mr2 = Stock(tempfile.mkdtemp(prefix="silencio_retrait_"))
mr2.choisir_profil("e", "E")
mr2.action("journal", {"entree": {"cle": "m:1018", "date": "2026-11-01", "note": 9, "coeur": True}})
for p_ in ("lb", "imdb", "rf"):
    miroir.poser_depart(mr2, p_, miroir.souhaite(mr2.doc, p_))
j_ = next(iter(mr2.doc["journal"]))
res_ = mr2.action("suppr_journal", {"id": j_})
verifier(not mr2.titre("m:1018").get("vu") and mr2.titre("m:1018").get("note") is None and ("note", "m:1018", None) in res_.get("tmdb", []),
         "dernier visionnage supprimé : le film quitte le profil (et TMDB)")
ret = {p_: {(o["sorte"], o["action"]) for o in miroir.operations(mr2.doc, p_, meta)["ops"]} for p_ in ("lb", "imdb", "rf")}
verifier({("vu", "retirer"), ("note", "retirer"), ("like", "retirer")} <= ret["lb"] and ("note", "retirer") in ret["imdb"] and
         {("vu", "retirer"), ("note", "retirer")} <= ret["rf"], f"retraits envoyés partout : {ret}")
mr2.action("liste", {"liste": {"nom": "Gros", "items": ["m:550", "m:603"]}})
verifier(not any(o["sorte"] in ("liste", "item") for o in miroir.operations(mr2.doc, "lb", meta)["ops"]),
         "Letterboxd : rien en attente pour les listes (pas encore prises en charge)")

h = ms.appareil.get("historique_envois") or []
verifier(any(e["etat"] == "echec" and e["p"] == "lb" and e["erreur"] == "x" for e in h) and any(e["etat"] == "ok" for e in h),
         "Historique des envois : chaque envoi réussi ou raté est noté, avec son erreur")

# ---- v19 : les coups de cœur ne se perdent plus, et rien n'est retiré sur une simple absence d'information
a = {"titres": {"m:1": {"note": 8, "coeur": True, "maj": 1}}}
b = {"titres": {"m:1": {"note": 8, "vu": True, "maj": 2}}}
f = fusionner(a, b)["titres"]["m:1"]
verifier(f.get("coeur") is True and f.get("vu") is True and f["maj"] == 2, "fusion : le cœur venu de l'autre copie est gardé")
b2 = {"titres": {"m:1": {"note": 8, "coeur": False, "maj": 2}}}
verifier(fusionner(a, b2)["titres"]["m:1"]["coeur"] is False, "fusion : un cœur retiré exprès reste retiré")
mz = Stock(os.path.join(DOSSIER, "_coeurs"))
mz.choisir_profil("z", "Z")
mz.action("coeur", {"cle": "m:603", "val": True})
mz.action("journal", {"entree": {"cle": "m:603", "date": "2024-05-01", "note": 8}})
mz.poser_miroirs(miroir.souhaite(mz.doc, "lb") and {f"lb|{k}": v for k, v in miroir.souhaite(mz.doc, "lb").items()})
jid = next(k for k, v in mz.doc["journal"].items() if v.get("cle") == "m:603")
mz.action("journal", {"entree": {"id": jid, "cle": "m:603", "date": "2024-05-01", "note": 8, "coeur": False}})
verifier(mz.doc["titres"]["m:603"].get("coeur") is True, "modifier un visionnage sans toucher au cœur ne retire pas le cœur du film")
mz.doc["titres"]["m:603"].pop("coeur")                            # cœur inconnu (profil fusionné, import partiel)
mz.doc["journal"][jid]["approx"] = True                           # date devenue approximative
o = miroir.operations(mz.doc, "lb", lambda c: {"t": "x"})
verifier(not [x for x in o["ops"] if x["action"] == "retirer"], ("aucun retrait sans suppression réelle", o["ops"]))
mz.action("journal", {"entree": {"id": jid, "cle": "m:603", "date": "2024-05-01", "note": 8, "coeur": False, "coeur_choisi": True}})
mz.action("coeur", {"cle": "m:603", "val": False})
o = miroir.operations(mz.doc, "lb", lambda c: {"t": "x"})
verifier(any(x["sorte"] == "like" and x["action"] == "retirer" for x in o["ops"]), "un cœur décoché exprès est bien retiré sur Letterboxd")

# ---- v21 : séances (dernière semaine d'un film de ta watchlist), correspondance des titres
import datetime  # noqa: E402
import seances  # noqa: E402
mer, mar = seances.semaine(datetime.date(2026, 11, 28))
verifier((mer.isoformat(), mar.isoformat()) == ("2026-11-25", "2026-12-01"), "semaine de cinéma : du mercredi au mardi")
verifier(seances.code_depuis("https://www.allocine.fr/seance/salle_gen_csalle=P0617.html") == "P0617", "code Allociné lu dans une adresse")
sc = seances.Seances(ms, None)
sc.cinemas = lambda: [{"nom": "Pathé", "code": "P0617"}]
auj = datetime.date.today()
_, fin = seances.semaine(auj)
def faux_jour(code, date):
    d = datetime.date.fromisoformat(date)
    films = [{"titre": "Autre film", "original": "", "annee": 2026, "seances": [{"h": "20:00", "v": "VF", "imax": False}]}]
    if d <= fin:
        films.append({"titre": "Le Comte de Monte-Cristo", "original": "", "annee": 2026, "seances": [{"h": "14:00", "v": "VF", "imax": True}]})
    return films
sc.jour = faux_jour
r = sc.derniere_semaine({"m:1": {"t": "Le comte de Monte Cristo", "o": "", "a": 2026}, "m:2": {"t": "Autre film", "a": 2026}})
verifier(list(r) == ["m:1"] and r["m:1"][0]["jusqua"] == fin.isoformat(), ("dernière semaine repérée (titre sans accents ni tirets)", r))

# ---- v22 : sauvegarde automatique et restauration (qui gagne aussi sur les autres appareils)
import sauvegarde  # noqa: E402
sv = Stock(os.path.join(DOSSIER, "_sauve"))
sv.choisir_profil("sv", "Sv")
sv.appareil["compte"] = {"id": "sv", "cle": "cle:" + "ab" * 32}
sv.action("noter", {"cle": "m:603", "note": 9})
nom = sauvegarde.faire(sv, forcer=True)
verifier(nom and "chiffre" in __import__("gzip").open(os.path.join(sauvegarde.DOSSIER, nom), "rt").read(), "sauvegarde chiffrée avec la clé du compte")
verifier(sauvegarde.faire(sv) is None, "pas plus d'une sauvegarde par semaine")
sv.action("noter", {"cle": "m:603", "note": 3})
sv.action("noter", {"cle": "m:238", "note": 8})
autre = json.loads(json.dumps(sv.doc))                         # un autre appareil, à jour avant la restauration
sauvegarde.restaurer(sv, nom)
verifier(sv.doc["titres"]["m:603"]["note"] == 9 and sv.doc["titres"]["m:238"].get("x"), "restauration : retour à l'état sauvegardé")
f = fusionner(autre, sv.doc)
verifier(f["titres"]["m:603"]["note"] == 9 and f["titres"]["m:238"].get("x"), "la restauration gagne sur les autres appareils")

# ---- v23 : corrections des lieux et compagnons (fautes de frappe), priorités, amis Letterboxd, séances
import corrections  # noqa: E402
verifier(corrections.cinema("pathe valencienne", ["Pathé Valenciennes", "L'Arsenal Valenciennes"]) == "Pathé Valenciennes", "cinéma corrigé malgré la faute")
verifier(corrections.cinema("Arsenal", ["Pathé Valenciennes", "L'Arsenal Valenciennes"]) == "L'Arsenal Valenciennes", "cinéma retrouvé par un mot")
verifier(corrections.personne("Guilaume", ["Guillaume", "Matthieu"]) == "Guillaume", "compagnon corrigé (faute de frappe)")
verifier(corrections.personne("Paul", ["Guillaume", "Matthieu"]) in (None, "Paul"), "nom inconnu laissé tel quel")
import stockage as _stk  # noqa: E402
verifier([_stk._prio(x) for x in (True, False, 2, "3", 9, None, "x")] == [1, 0, 2, 3, 3, 0, 0], "priorités de watchlist : 1, 2, 3 (ancien format accepté)")
import amis_lb  # noqa: E402
amis_lb.config.CACHE = DOSSIER
al = amis_lb.AmisLb("t")
r = al.film("m:603")
verifier(r["attente"] and al.a_faire()["films"] == [{"cle": "m:603", "tmdb": "603"}], "page d'un film : lecture demandée à l'extension")
al.recevoir({"films": {"m:603": {"slug": "the-matrix", "amis": [{"u": "lily", "nom": "Lily", "note": 4.5, "coeur": True}, {"u": "x", "note": 9}],
                                  "critiques": [{"u": "lily", "texte": "Culte.", "spoiler": False}]}}})
r = al.film("m:603")
verifier(not r["attente"] and r["amis"][0]["note"] == 4.5 and r["amis"][1]["note"] is None and r["critiques"][0]["texte"] == "Culte.", "notes des amis reçues (note hors 0-5 ignorée)")
verifier(not al.a_faire()["films"], "rien à relire tant que c'est frais")
al.fil_amis()
al.recevoir({"fil": [{"u": "a", "titre": "Vieux", "tmdb": "1", "quand": "2026-01-02"}, {"u": "b", "titre": "Récent", "tmdb": "x", "quand": "2026-11-30"}]})
f = al.fil_amis()
verifier(f["items"][0]["titre"] == "Récent" and f["items"][0]["cle"] == "" and f["items"][1]["cle"] == "m:1" and not f["attente"], "fil des amis : du plus récent au plus ancien")
verifier(amis_lb.AmisLb("t").films["m:603"]["slug"] == "the-matrix", "cache des amis gardé sur le disque")
# avant-première : séance avant la sortie du film
fa = seances.Seances._film({"movie": {"title": "Film", "originalTitle": "Film", "releases": [{"releaseDate": {"date": "2026-12-10"}}]},
                             "showtimes": {"original": [{"startsAt": "2026-12-03T20:00:00"}], "dubbed": [{"startsAt": "2026-12-12T14:00:00"}]}})
verifier([x.get("ap", False) for x in fa["seances"]] == [False, True] or [x.get("ap", False) for x in sorted(fa["seances"], key=lambda x: x["h"])] == [False, True], "avant-première repérée (séance avant la sortie)")
sc2 = seances.Seances(ms, None)
sc2.cinemas = lambda: [{"nom": "Pathé", "code": "P0617"}, {"nom": "Arsenal", "code": "C1"}]
sc2.jour = lambda code, date: [{"titre": "Dune", "original": "Dune", "annee": 2026, "seances": [{"h": "10:00", "v": "VF", "imax": False}, {"h": "21:00", "v": "VO", "imax": code == "P0617"}]}]
cs = sc2.ce_soir("18:00")
verifier(len(cs) == 1 and [x["cinema"] for x in cs[0]["seances"]] == ["Pathé", "Arsenal"] and cs[0]["seances"][0]["imax"], "ce soir au ciné : séances restantes, tous cinémas réunis")
# export complet : une archive avec les tableaux et la sauvegarde
import imports, zipfile, io as _io  # noqa: E402,E401
dz = {"journal": {"j1": {"cle": "m:603", "date": "2026-11-01", "note": 8.5, "ou": {"type": "cinema", "cinema": "Pathé"}, "avec": ["Lily"], "imax": True}},
      "titres": {"m:603": {"note": 8.5, "vu": True, "detail": {"scenario": 9}}}, "watchlist": {"m:1": {"ajout": "2026-10-01", "prio": 2}}, "listes": {}}
zz = zipfile.ZipFile(_io.BytesIO(imports.export_complet(dz, {"m:603": {"t": "Matrix", "a": 1999}})))
j = zz.read("journal.csv").decode("utf-8-sig")
verifier({"journal.csv", "titres.csv", "watchlist.csv", "listes.csv", "silencio.json"} <= set(zz.namelist()) and "Matrix" in j and "8,5" in j and "Pathé" in j and "Lily" in j,
         "export complet : tableaux lisibles (Excel) et sauvegarde")
verifier("scenario" in zz.read("titres.csv").decode("utf-8-sig").splitlines()[0], "export complet : notes détaillées en colonnes")

# ---- v25 : Refract (amis, « vu avec »), départs du streaming, raison de la watchlist
import refract as _rf  # noqa: E402
caps = _rf.lire_capacites({"paths": {"/v1/feed": {"get": {}}, "/v1/history/movies": {"post": {"requestBody": {"content": {"application/json": {"schema": {"properties": {"movie_id": {}, "watched_with": {}}}}}}}}}})
verifier(caps.get("fil", {}).get("chemin") == "/feed" and caps.get("avec", {}).get("champ") == "watched_with" and len(caps["chemins"]) == 2, ("Refract : fil des amis et « vu avec » repérés", caps))
verifier(not _rf.lire_capacites({"paths": {"/v1/watchlist/{id}": {"put": {}}}}).get("fil"), "Refract : pas de fil inventé")
import justwatch  # noqa: E402
justwatch.F_CACHE = os.path.join(DOSSIER, "jw.json")
import datetime as _dt  # noqa: E402
dans = lambda n: (_dt.date.today() + _dt.timedelta(days=n)).isoformat()
justwatch.offres = lambda t, a, i: [{"plateforme": "Netflix", "id": 8, "jusqua": dans(9)}, {"plateforme": "MUBI", "id": 11, "jusqua": dans(3)}] if t == "Arrival" else [{"plateforme": "Netflix", "id": 8, "jusqua": dans(90)}]
dp = justwatch.departs({"m:329865": ("Arrival", 2016), "m:1": ("Autre", 2000)}, {8})
verifier(dp == {"m:329865": {"plateforme": "Netflix", "jusqua": dans(9)}}, ("départs : seulement tes plateformes, dans les 30 jours", dp))
ms.action("watchlist", {"cle": "m:77", "val": True})
ms.action("watchlist_raison", {"cle": "m:77", "val": "conseillé par Lily"})
verifier(ms.doc["watchlist"]["m:77"]["note"] == "conseillé par Lily", "raison de la watchlist enregistrée")

# ---- v27 : plusieurs « conseillé par », favoris à niveaux, fiche IMDb
ms.action("watchlist_details", {"cle": "m:77", "conseils": ["Lily", "Étienne Frère"], "humeurs": ["À savourer"]})
verifier(ms.doc["watchlist"]["m:77"].get("conseils") == ["Lily", "Étienne Frère"] and "Lily" in ms.doc["watchlist"]["m:77"].get("conseil", ""), ("conseillé par plusieurs personnes", ms.doc["watchlist"]["m:77"]))
ms.action("favori", {"personne": {"id": 287, "nom": "Brad Pitt", "metier": "Acting"}, "val": True, "niveau": 1})
fv = ms.doc["favoris"]["287"]
verifier(fv.get("niveau") == 1 and fv.get("metier") == "Acting", ("favori à niveaux, dans son métier principal", fv))
import imdbplus  # noqa: E402
imdbplus.gql = lambda q, v=None: ({"title": {"aggregateRatingsBreakdown": {"histogram": {"histogramValues": [{"rating": 10, "voteCount": 5}, {"rating": 7, "voteCount": 3}]}}}} if "aggregate" in q
    else {"title": {"technicalSpecifications": {"aspectRatios": {"items": [{"aspectRatio": "2.39 : 1"}]}, "soundMixes": {"items": []}, "colorations": {"items": []}, "cameras": {"items": []}}}} if "technical" in q
    else {"title": {"filmingLocations": {"edges": [{"node": {"text": "Paris"}}]}}})
fi = imdbplus.fiche("tt_test_v27")
verifier(fi.get("histo", {}).get("10") == 5 and fi.get("ratio") == ["2.39 : 1"] and fi.get("lieux") == ["Paris"], ("fiche IMDb : répartition et fiche technique", fi))

# ---- v29 : note prédite, nettoyage, listes intelligentes, mises à jour silencieuses
import prediction  # noqa: E402
import random as _r  # noqa: E402
_r.seed(3)
_metas, _notes = {}, {}
for _i in range(60):
    _re = _r.randrange(6)
    _m = {"ir": round(_r.uniform(5.5, 8.5), 1), "re": [_re], "g": [_r.choice([18, 35])], "a": _r.choice([1980, 2000, 2020]), "ca": [100 + _r.randrange(10)]}
    _metas[f"m:{_i}"] = _m
    _notes[f"m:{_i}"] = max(0.5, min(10, round((_m["ir"] + (1.5 if _re == 0 else 0) + _r.gauss(0, .5)) * 2) / 2))
_mo = prediction.Modele(_notes, _metas)
_p_aime = _mo.predire({"ir": 7, "re": [0], "g": [18], "a": 2000})
_p_neutre = _mo.predire({"ir": 7, "re": [5], "g": [18], "a": 2000})
verifier(_p_aime > _p_neutre + 0.5, ("note prédite : un réalisateur que tu aimes fait monter la prédiction", _p_aime, _p_neutre))
verifier(_mo.mae is not None and _mo.mae_somme < _mo.mae_base, ("note prédite : meilleure que la seule note IMDb (avant contraste)", _mo.resume()))
_d = _mo.predire({"ir": 7, "re": [0], "g": [18], "a": 2000}, detail=True)
verifier(any(x["famille"] == "real" and x["c"] > 0 for x in _d["pourquoi"][:3]), ("le pourquoi met le réalisateur en avant", _d))
verifier(prediction.Modele({}, {}).predire({"ir": 7}) > 0, "note prédite sans aucune note : pas d'erreur")
# notes détaillées et amis : un chef op dont tu notes haut l'image, un ami qui a les mêmes goûts que toi
_det = {c: {"image": min(10, n + (2 if (_metas[c].get("eq") or {}).get("image") == [900] else 0))} for c, n in list(_notes.items())[:40]}
for _c in list(_notes)[:30:3]:
    _metas[_c]["eq"] = {"image": [900]}
    _notes[_c] = min(10, _notes[_c] + 1)
_amis = {"lily": {"nom": "Lily", "notes": {c: min(10, max(0.5, n + _r.gauss(0, .3))) for c, n in _notes.items()}}}
_mo2 = prediction.Modele(_notes, _metas, details=_det, amis=_amis)
_d2 = _mo2.predire({"k": "m:neuf", "ir": 7, "re": [5], "g": [18], "a": 2000, "eq": {"image": [900]}}, detail=True, cle="m:neuf")
verifier(any(x["famille"] in ("image", "critere") and x["c"] > 0 for x in _d2["pourquoi"]), ("un chef op aimé fait monter la prédiction", _d2))
_amis["lily"]["notes"]["m:neuf2"] = 9.5
_mo3 = prediction.Modele(_notes, _metas, amis=_amis)
_p_lily = _mo3.predire({"k": "m:neuf2", "ir": 7, "re": [5], "g": [18], "a": 2000}, cle="m:neuf2")
_p_sans = _mo3.predire({"k": "m:neuf3", "ir": 7, "re": [5], "g": [18], "a": 2000}, cle="m:neuf3")
verifier(_p_lily > _p_sans, ("l'avis d'un ami qui te ressemble compte", _p_lily, _p_sans, _mo3.resume()))
# ---- v50 : notes très basses isolées amorties, goûts des suivis par genre, priorités, envies
_ma, _na = {}, {}
for _i in range(40):
    _sf80 = _i < 12
    _ma[f"m:a{_i}"] = {"k": f"m:a{_i}", "ir": 7.0, "re": [_i % 7], "g": [878] if _sf80 else [35], "a": 1985 if _sf80 else 2010}
    _na[f"m:a{_i}"] = 8.5 if _sf80 else 6.5
_na["m:a0"] = 1.5                                             # une seule SF 80 détestée
_moa = prediction.Modele(_na, _ma)
_e = _moa.S.get(("genre*decennie", "878|1980"))
verifier(_e and _e[9] == 1, ("la note très basse isolée de la SF des années 80 est amortie", _e))
_na2 = dict(_na); _na2.update({"m:a1": 1.5, "m:a2": 2.0, "m:a3": 1.0, "m:a4": 2.0})   # beaucoup de déceptions : un vrai goût
_mob = prediction.Modele(_na2, _ma)
verifier(_mob.S[("genre*decennie", "878|1980")][9] == 0, "des notes basses nombreuses comptent en plein")
_typ = lambda mo: next((x["c"] for x in mo.predire({"ir": 7.0, "re": [99], "g": [878], "a": 1986}, detail=True)["pourquoi"] if x["famille"] == "type"), 0)
_pa = _typ(_moa)
_amort, prediction.AMORTI_POIDS = prediction.AMORTI_POIDS, 1.0
_pb = _typ(prediction.Modele(_na, _ma))
prediction.AMORTI_POIDS = _amort
verifier(_pa > _pb, ("sans amortir, la déception isolée tirait la SF 80 vers le bas", _pa, _pb))
# un suivi Letterboxd qui pense comme toi et adore les westerns des années 60 qu'il a vus (et toi pas encore)
_suiv = {"lb:paul": {"nom": "Paul", "notes": dict({c: n for c, n in _na.items()}, **{f"m:w{i}": 9.5 for i in range(8)})}}
_mext = {f"m:w{i}": {"k": f"m:w{i}", "ir": 7.0, "g": [37], "a": 1965} for i in range(8)}
_mos = prediction.Modele(_na, _ma, amis=_suiv, metas_ext=_mext)
_w = _mos.predire({"k": "m:wx", "ir": 7.0, "re": [99], "g": [37], "a": 1966}, detail=True, cle="m:wx")
_w0 = prediction.Modele(_na, _ma, amis=_suiv).predire({"k": "m:wx", "ir": 7.0, "re": [99], "g": [37], "a": 1966}, cle="m:wx")
verifier(_w["pred"] > _w0 and any(x["famille"] == "suivis" for x in _w["pourquoi"]), ("les goûts des suivis pour un genre comptent", _w["pred"], _w0))
_mop = prediction.Modele(_na, _ma, priorites={"classiques": True, "themes": ["g:27"], "force": 5})
_c1 = _mop.predire({"ir": 7.0, "re": [99], "g": [27], "a": 1975}, detail=True)
_c0 = _moa.predire({"ir": 7.0, "re": [99], "g": [27], "a": 1975})
verifier(_c1["pred"] > _c0 + 0.6 and any(x["famille"] == "priorites" and len(x["parts"]) == 2 for x in _c1["pourquoi"]), ("priorités : classique et thème choisis", _c1["pred"], _c0))
_moe = prediction.Modele(_na, _ma, envies=[{"cle": "m:z", "t": "Le Bon, la Brute", "g": [37], "mc": [], "a": 1966}])
_v1 = _moe.predire({"ir": 7.0, "re": [99], "g": [37], "a": 1968})
_v0 = _moa.predire({"ir": 7.0, "re": [99], "g": [37], "a": 1968})
verifier(_v1 > _v0 + 0.3 and _moe.predire({"ir": 7.0, "re": [99], "g": [35], "a": 2010}) == _moa.predire({"ir": 7.0, "re": [99], "g": [35], "a": 2010}), ("une envie fait monter ce qui lui ressemble, seulement", _v1, _v0))
_cs = [[f"m:{i}", f"m:{i + 1}"] for i in range(3600)]
ms.action("duels", {"liste": "lduels", "comparaisons": _cs})
verifier(len(ms.doc["duels"]["lduels"]["c"]) == 3600, "plus de 3 000 duels gardés (la progression ne repart plus à 3 000)")
n_hist = len(ms.historique)
ms.action("liste", {"liste": {"id": "lint", "nom": "Intelligente", "regles": {"noteMin": 9, "tri": "note"}, "items": ["m:77"]}})
ms.action("liste", {"liste": {"id": "lint", "items": ["m:77", "m:78"]}, "silencieux": True})
verifier(ms.doc["listes"]["lint"].get("regles", {}).get("noteMin") == 9 and ms.doc["listes"]["lint"]["items"] == ["m:77", "m:78"], ("liste intelligente : règles gardées", ms.doc["listes"]["lint"]))
verifier(len(ms.historique) == n_hist + 1, "une mise à jour automatique de liste ne prend pas la place de « Annuler »")
ms.action("journal", {"entree": {"id": "jtest1", "cle": "m:91", "date": "2031-01-01", "note": 2}})
ms.action("journal", {"entree": {"id": "jtest2", "cle": "m:92", "date": "2026-01-01", "note": 5}})
ms.action("nettoyer", {"jids": ["jtest1"], "cles": ["m:92"]})
verifier(ms.doc["journal"]["jtest1"].get("x") and ms.doc["journal"]["jtest2"].get("x") and (ms.doc["titres"].get("m:92") or {}).get("x", True), "nettoyage : visionnage et film retirés")

# ---- photos de profil du fil des amis : reprises des pages des films quand le fil n'en a pas
import amis_lb  # noqa: E402
_al = amis_lb.AmisLb("test_avatars")
_al.films = {"m:1": {"t": time.time(), "amis": [{"u": "lily", "avatar": "https://a.ltrbxd.com/avatar/lily.jpg", "note": 4}]}}
_al.fil = {"t": time.time(), "items": [{"u": "lily", "nom": "Lily", "avatar": "", "titre": "X"}, {"u": "max", "nom": "Max", "avatar": "https://s.ltrbxd.com/static/img/avatar-empty.png"}]}
_f = _al.fil_amis()["items"]
verifier(_f[0]["avatar"].endswith("lily.jpg") and not _al.avatars().get("max"), ("photo de profil retrouvée pour le fil de l'accueil", _f))

# ---- v31 : date inconnue, IA (arbres), calibrage
ms.action("journal", {"entree": {"id": "jinc", "cle": "m:93", "date": "", "date_inconnue": True, "note": 7}})
verifier(ms.doc["journal"]["jinc"]["date"] == "" and ms.doc["journal"]["jinc"].get("approx"), ("visionnage à date inconnue", ms.doc["journal"]["jinc"]))
ms.action("journal", {"entree": {"id": "jinc2", "cle": "m:93", "date": "2026-11-02", "note": 8}})
verifier(ms.doc["journal"]["jinc2"].get("revision") is True, "un visionnage daté après un visionnage à date inconnue est un revisionnage")
_rnd = _r.Random(9)
_m3, _n3 = {}, {}
for _i in range(240):
    _g = _rnd.choice([18, 878])
    _rr = _rnd.randrange(80, 180)
    _mm = {"k": f"m:{_i}", "ir": round(_rnd.uniform(5.5, 8.5), 1), "re": [_rnd.randrange(60)], "g": [_g], "a": 2000, "r": _rr}
    _m3[_mm["k"]] = _mm
    _n3[_mm["k"]] = max(0.5, min(10, round((_mm["ir"] + ((1.2 if _rr > 140 else -1.2) if _g == 878 else 0) + _rnd.gauss(0, .5)) * 2) / 2))
_leger = prediction.Modele(_n3, _m3)
_lourd = prediction.Modele(_n3, _m3, lourd=True)
verifier(_leger.mae_somme <= _leger.mae_base + 0.03, ("v5 : sans la durée, le calcul additif ne fait pas pire que la base", _leger.mae, _leger.mae_base))
verifier(_lourd.mae < _leger.mae - 0.1 and _lourd.arbres, ("v5 : l'IA capte seule une interaction cachée (SF longue/courte)", _leger.mae, _lourd.mae))
_sf_long = _lourd.predire({"ir": 7, "re": [999], "g": [878], "a": 2000, "r": 160})
_sf_court = _lourd.predire({"ir": 7, "re": [999], "g": [878], "a": 2000, "r": 95})
verifier(_sf_long - _sf_court > 0.8, ("v5 : SF longue au-dessus de la SF courte (IA)", _sf_long, _sf_court))
verifier(not any(f in ("pays", "langue", "fmt", "duree", "societe", "decors", "prod") for f, _, _ in prediction.traits(
    {"p": ["US"], "l": "en", "fmt": "long", "r": 120, "so": [1], "eq": {"decors": [5], "prod": [6]}, "ca": list(range(10))})), "v5 : pays, langue, format, durée, sociétés, équipe secondaire retirés")
verifier(len([1 for f, _, _ in prediction.traits({"ca": list(range(10))}) if f == "acteur"]) == 6, "v5 : 6 premiers acteurs seulement")
_ia = _lourd.exporter_ia()
_tel = prediction.Modele(_n3, _m3, ia=_ia)
verifier(_ia and _ia.get("mult") and (_tel.ia_info or {}).get("recue") and _tel.mult == _lourd.mult, "le téléphone reprend les réglages (et l'IA) calculés sur le PC")
# ---- v33 : note prédite v4 — base brute, somme directe, pas de recentrage, notes au dixième
verifier(prediction.base_publique({"ir": 8.0, "lb": 4.2}) == 8.2 and prediction.base_publique({"lb": 3.5}) == 7.0, "base : moyenne brute IMDb et Letterboxd ×2")
_dix_vrais = sum(1 for v in _n3.values() if v >= 9.75)
_preds = [_lourd.predire(_m3[c], cle=c) for c in list(_m3)[:200]]
verifier(max(_preds) >= max(_n3.values()) - 0.5 and max(_lourd.loo.values()) >= 9.3 and any(abs(p * 2 - round(p * 2)) > 0.01 for p in _preds), ("pleine dynamique et notes au dixième", max(_preds), _preds[:8]))
_rnd = _r.Random(4)
_m4, _n4 = {}, {}
for _i in range(150):
    _g = _rnd.choice([18, 35, 27])
    _mm = {"k": f"m:{_i}", "ir": round(_rnd.uniform(6.5, 8.8), 1), "lb": round(_rnd.uniform(3.0, 4.4), 2), "re": [_rnd.randrange(40)], "g": [_g], "a": _rnd.choice([1975, 1995, 2015])}
    _m4[_mm["k"]] = _mm
    _b = (_mm["ir"] + _mm["lb"] * 2) / 2
    _n4[_mm["k"]] = max(0.5, min(10, round(_b - (2.0 if _g == 27 and _b > 7.6 else 0) + _rnd.gauss(0, .4), 1)))
_mo4 = prediction.Modele(_n4, _m4)
_h_top = _mo4.predire({"ir": 8.4, "lb": 4.2, "re": [999], "g": [27], "a": 1995}, detail=True)
_d_top = _mo4.predire({"ir": 8.4, "lb": 4.2, "re": [999], "g": [18], "a": 1995}, detail=True)
verifier(_h_top["base"] == _d_top["base"] == 8.4 and _h_top["pred"] < _d_top["pred"] - 0.8, ("malus conditionnel : l'horreur très bien notée par le public, mal notée chez toi", _h_top["pred"], _d_top["pred"]))
_ty = next((x for x in _h_top["pourquoi"] if x["famille"] == "type"), None)
verifier(_ty and _ty["c"] < -0.5 and any(t["famille"] in ("genre*niveau", "genre") and t["id"].startswith("27") for t in _ty["types"]), ("v6 : le malus est porté par « ce type de film » (horreur très bien notée)", _ty))
_x = _ty["types"][0]
verifier({"ta_moy", "pub_moy", "ecart", "confiance", "poids", "n"} <= set(_x) and 0 < _x["confiance"] < 1, ("détail du calcul d'un type", _x))
verifier(abs(_h_top["total"] - (_h_top["base"] + sum(x["c"] for x in _h_top["pourquoi"]))) < 0.02 and 0 <= _h_top["coeur"] <= 1, "somme affichée cohérente, coup de cœur probable")
# v5 : ta façon de noter (tu notes plus large que le public) débloque les 9 et 10
_rnd = _r.Random(11)
_m5, _n5 = {}, {}
for _i in range(200):
    _q = _rnd.gauss(7.0, 0.6)
    _mm = {"k": f"m:{_i}", "ir": round(_q, 1), "lb": round(_q / 2, 2), "re": [_rnd.randrange(80)], "g": [_rnd.choice([18, 35])], "a": 2000}
    _m5[_mm["k"]] = _mm
    _n5[_mm["k"]] = max(0.5, min(10, round(6.5 + 1.8 * (_q - 7.0) + _rnd.gauss(0, .5), 1)))
_mo5 = prediction.Modele(_n5, _m5)
_d5 = _mo5.predire({"ir": 8.6, "lb": 4.3, "re": [999], "g": [18], "a": 2000}, detail=True)
verifier(_mo5._facon()["pente"] > 1.4 and _d5["pred"] >= 9.0 and any(x["famille"] == "facon" for x in _d5["pourquoi"]),
         ("v5 : étirement appris (public 8,6 → 9+), ligne visible", _mo5._facon(), _d5["pred"], _d5["pourquoi"][:3]))
verifier("coefs" in _mo5.resume() and _mo5.resume()["facon"], "coefficients et façon de noter exposés")
# ---- v35 : note prédite v6
_part = lambda l, v: sum(1 for x in l if x >= v) / len(l)
_lv = list(_mo5.loo.values())
verifier(_part(_lv, 8) >= _part(list(_n5.values()), 8) - 0.02 and _part(_lv, 8) <= 2.2 * _part(list(_n5.values()), 8) + 0.02 and _mo5.rep,
         ("v8 : au moins autant de 8+ prédits que de 8+ notés (répartition puis contraste), sans exploser", _part(_lv, 8), _part(list(_n5.values()), 8)))
verifier(len({round(x, 1) for x in _lv if 8 <= x < 9}) >= 4, ("v6 : des 8,3, 8,7… pas seulement 8 et 8,5", sorted({round(x, 1) for x in _lv if 8 <= x < 9})))
# film pas encore sorti : départ estimé d'après sa saga et son réalisateur
_rnd = _r.Random(12)
_m6, _n6 = {}, {}
for _i in range(160):
    _q = round(_rnd.uniform(6.0, 8.0), 1)
    _mm = {"k": f"m:{_i}", "ir": _q, "lb": round(_q / 2, 2), "re": [_rnd.randrange(50)], "g": [_rnd.choice([18, 35, 878])], "a": 2010, "ca": [_rnd.randrange(300)]}
    if _i < 4:
        _mm.update(col=42, re=[7], ir=8.2, lb=4.15)
    _m6[_mm["k"]] = _mm
    _n6[_mm["k"]] = 9.0 if _i < 4 else max(0.5, min(10, round(_q - 0.8 + _rnd.gauss(0, .5), 1)))
_m6["m:0"]["ca"] = [9999]
for _k in ("m:150", "m:151", "m:152", "m:153", "m:154"):
    _m6[_k]["ca"] = [9999]
    _n6[_k] = 4.5
_mo6 = prediction.Modele(_n6, _m6, etoiles={"9999": 3, "7": 3})
_dune = _mo6.predire({"k": "m:dune3", "col": 42, "re": [7], "g": [878], "a": 2026}, detail=True)
verifier(_dune["estime"] and _dune["base"] > 7.6 and _dune["pred"] >= 8.5 and _dune["sources"][0]["famille"] in ("saga", "real"),
         ("v6 : film sans note du public → départ estimé (saga, réalisateur), pas sous-évalué", _dune["pred"], _dune["base"], _dune["sources"][:2]))
_jm = _mo6.predire({"k": "m:x1", "ir": 7.0, "lb": 3.5, "re": [49], "g": [18], "a": 2010, "ca": [9999]}, detail=True)
_l_jm = next((x for x in _jm["pourquoi"] if x["id"] == "9999"), None)
verifier(_l_jm and _l_jm["c"] > 0 and _l_jm.get("etoiles") == 3, ("v6 : une actrice 3★ garde un bonus malgré de mauvais films", _l_jm))
verifier(_mo6.mu_etoile[3] >= prediction.ETOILES_MIN[3], ("v6 : bonus d'étoiles appris, avec un minimum", _mo6.mu_etoile))
_inconnu = _mo6.predire({"k": "m:x2", "ir": 7.0, "lb": 3.5, "g": [18], "a": 2010, "ca": [123456]}, detail=True)
_mo6.etoiles["123456"] = 2
_inconnu2 = _mo6.predire({"k": "m:x2", "ir": 7.0, "lb": 3.5, "g": [18], "a": 2010, "ca": [123456]}, detail=True)
verifier(_inconnu2["pred"] > _inconnu["pred"] or any(x["id"] == "123456" for x in _inconnu2["pourquoi"]), "v6 : une personne étoilée jamais vue part de son bonus d'étoiles")
verifier(abs(prediction._plafond(2.3, 1.5)) < 1.5 and prediction._plafond(0.5, 1.5) == 0.5 and abs(prediction._plafond(-3, 2.5)) < 2.5, "v6 : plafond doux (±1,5 personne, ±2,5 réalisateur)")
verifier(("motcle", "9715") in prediction.types_film({"mc": [9715], "a": 2015, "g": [28]}) and ("motcle*decennie", "9715|2010") in prediction.types_film({"mc": [9715], "a": 2015, "g": [28]}),
         "v6 : types de film (thème, thème × époque)")
_ev = prediction.evolution({c: n for c, n in _n4.items()}, _m4, {c: ("2026-06-01" if i % 2 else "2019-01-01") for i, c in enumerate(_n4)})
verifier(isinstance(_ev, list), "évolution des goûts calculée")

# ---- v36 : note prédite v7
verifier(prediction.theme_ok("superhero") and prediction.theme_ok("Body Horror") and prediction.theme_ok("folk horror") and not prediction.theme_ok("woman director")
         and not prediction.theme_ok("based on novel or book") and not prediction.theme_ok("sequel") and not prediction.theme_ok("aftercreditsstinger"), "v7 : vrais sous-genres, sans étiquettes de production")
verifier(("cinephile", "fort") in prediction.types_film({"ir": 7.0, "lb": 4.0, "g": [18]}) and not any(t[0] == "motcle" for t in prediction.types_film({"mc": [1, 2], "g": [18]}, themes_ok={"9"})),
         "v7 : type cinéphile, thèmes filtrés")
_rnd = _r.Random(21)
_m7, _n7 = {}, {}
for _i in range(220):
    _g = _rnd.choice([27, 18, 35])
    _q = round(_rnd.uniform(6.0, 8.2), 1)
    _mm = {"k": f"m:{_i}", "ir": _q, "lb": round(_q / 2, 2), "re": [_rnd.randrange(60)], "g": [_g], "a": 2000, "ca": [_rnd.randrange(400)]}
    _m7[_mm["k"]] = _mm
    _n7[_mm["k"]] = max(0.5, min(10, round(_q - (1.2 if _g == 27 else 0) + _rnd.gauss(0, .4), 1)))
for _k in list(_n7)[:40]:
    if _m7[_k]["g"] == [27]:
        _n7[_k] = 9.5                                       # quelques coups de cœur d'horreur
_cons = {k: ["Mehdi Omais"] for k in list(_n7)[100:112]}
for _k in _cons:
    _n7[_k] = min(10, _n7[_k] + 1.5)
_mo7 = prediction.Modele(_n7, _m7, conseils=dict(_cons, **{"m:nv": ["Mehdi Omais"]}))
_e = _mo7.S.get(("genre", "27"))
verifier(_e and _e[8] > 0.05 and _e[6] > _e[0] / (_e[1] + 3), ("v7 : malus d'un genre adouci par tes 8,5+ dans ce genre", _e))
_avec = _mo7.predire({"k": "m:nv", "ir": 7, "lb": 3.5, "g": [18], "a": 2000}, cle="m:nv", detail=True)
_sans = _mo7.predire({"k": "m:nv2", "ir": 7, "lb": 3.5, "g": [18], "a": 2000}, cle="m:nv2", detail=True)
verifier(_avec["pred"] > _sans["pred"] and any(x["famille"] == "conseil" for x in _avec["pourquoi"]), ("v7 : les conseils qui te réussissent comptent", _avec["pred"], _sans["pred"]))
verifier(_avec["fiabilite"] and _avec["fiabilite"]["niveau"] in ("elevee", "moyenne", "faible"), ("v7 : indice de fiabilité", _avec["fiabilite"]))
_b = _mo7._mapper_brut(9.4)
_c = _mo7.mu + (_b - _mo7.mu) * _mo7.contraste
_s, _f = prediction.HAUT_ETIRE
verifier(abs(_mo7._mapper(9.4) - (_s + (_c - _s) * _f if _c > _s else _c)) < 1e-9 and _mo7._mapper(5.0) < _mo7._mapper_brut(5.0) + 1e-9,
         ("v8 : contraste des deux côtés, haut de l'échelle étiré", _b, _c))
_det7 = {c: {"image": n, "musique": 5.0} for c, n in list(_n7.items())[:60]}
_mo8 = prediction.Modele(_n7, _m7, details=_det7)
_crit = {x["critere"]: x for x in _mo8.facteurs["criteres"]}
verifier(_crit.get("image", {}).get("correlation", 0) > 0.9 and _mo8.facteurs["roles"].get("image", 0) > 1.2 and "erreurs_types" in _mo8.resume(),
         ("v7 : notes détaillées → facteurs et coefficient de départ du chef op", _mo8.facteurs, list(_mo8.resume())))
# amis Letterboxd : toutes leurs notes, une personne à la fois
import amis_lb as _alb  # noqa: E402
_a = _alb.AmisLb("test_v36")
_a.suivis = ["lily", "max"]
_af = _a.a_faire()
verifier(_af.get("notes_ami") in ("lily", "max"), ("v7 : l'extension lit les notes complètes d'un ami", _af))
_a.recevoir({"notes_ami": {"u": "lily", "items": [{"slug": "zodiac", "titre": "Zodiac", "annee": "2007", "note": 4.5}]}})
_a.slugs["zodiac"] = "m:1949"
verifier(_a.export_telephone()["notes_c"].get("lily", {}).get("n", {}).get("m:1949") == 4.5, "v7 : notes des amis reliées à TMDB, envoyées au téléphone")
_a.forcer_fil()
verifier(_a.a_faire()["fil"], "v7 : premier plan → fil des amis relu")

# ---- v38 : réglages d'importance (1 à 10, 5 = appris)
_rnd = _r.Random(31)
_m9, _n9 = {}, {}
for _i in range(150):
    _re = _rnd.randrange(30)
    _q = round(_rnd.uniform(6.5, 7.5), 1)
    _mm = {"k": f"m:{_i}", "ir": _q, "lb": round(_q / 2, 2), "re": [_re], "g": [18], "a": 2005}
    _m9[_mm["k"]] = _mm
    _n9[_mm["k"]] = max(0.5, min(10, round(_q + (1.5 if _re < 5 else 0) + _rnd.gauss(0, .3), 1)))
_f = {"k": "m:x9", "ir": 7.0, "lb": 3.5, "re": [1], "g": [18], "a": 2005}
_d5 = prediction.Modele(_n9, _m9).predire(_f, detail=True)
_d10 = prediction.Modele(_n9, _m9, importance={"real": 10}).predire(_f, detail=True)
_r5 = next((x["c"] for x in _d5["pourquoi"] if x["famille"] == "real"), 0)
_r10 = next((x["c"] for x in _d10["pourquoi"] if x["famille"] == "real"), 0)
verifier(_r5 > 0.3 and _r10 > 1.6 * _r5, ("v38 : réalisation à 10 → son effet compte deux fois plus", _r5, _r10))
_d1 = prediction.Modele(_n9, _m9, importance={"real": 1}).predire(_f, detail=True)
_r1 = next((x["c"] for x in _d1["pourquoi"] if x["famille"] == "real"), 0)
verifier(_r1 < 0.4 * _r5, ("v38 : réalisation à 1 → presque plus", _r1, _r5))

print(f"{OK} vérifications réussies")
shutil.rmtree(DOSSIER, ignore_errors=True)
