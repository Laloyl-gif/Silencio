"""Parcours complet de l'interface dans Chromium (téléphone et PC), avec les faux services.

python tests/test_interface.py [dossier_captures]
"""
import json
import os
import random
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, RACINE)
sys.path.insert(0, ICI)
CAPT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/silencio_captures"
os.makedirs(CAPT, exist_ok=True)
PF, PS = 9913, 8700
DONNEES = tempfile.mkdtemp(prefix="silencio_ui_")
ENV = dict(os.environ, SILENCIO_DONNEES=DONNEES, SILENCIO_PORT=str(PS), SILENCIO_SANS_NAVIGATEUR="1",
           SILENCIO_TMDB=f"http://127.0.0.1:{PF}/tmdb/3", SILENCIO_TMDB_IMG=f"http://127.0.0.1:{PF}/img/",
           SILENCIO_GITHUB=f"http://127.0.0.1:{PF}/github", SILENCIO_WIKIDATA=f"http://127.0.0.1:{PF}/wikidata",
           SILENCIO_IMDB=f"http://127.0.0.1:{PF}/imdb.tsv.gz", SILENCIO_REFRACT=f"http://127.0.0.1:{PF}/refract/v1", SILENCIO_ALLOCINE=f"http://127.0.0.1:{PF}/allocine", SILENCIO_IMDB_GQL=f"http://127.0.0.1:{PF}/imdbgql", SILENCIO_MONDE=f"http://127.0.0.1:{PF}/monde.json", SILENCIO_NOMINATIM=f"http://127.0.0.1:{PF}/nominatim", SILENCIO_JUSTWATCH=f"http://127.0.0.1:{PF}/justwatch", SILENCIO_NTFY=f"http://127.0.0.1:{PF}/ntfy")
os.environ.update({k: v for k, v in ENV.items() if k.startswith("SILENCIO_")})
import faux_services  # noqa: E402
faux_services.lancer(PF)
URL = f"http://127.0.0.1:{PS}"


def api(chemin, corps=None, entetes=None):
    req = urllib.request.Request(URL + chemin, data=json.dumps(corps).encode() if corps is not None else None,
                                 headers={"Content-Type": "application/json", **(entetes or {})}, method="POST" if corps is not None else "GET")
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


import atexit  # noqa: E402
import socket  # noqa: E402
with socket.socket() as _s:
    if _s.connect_ex(("127.0.0.1", PS)) == 0:
        sys.exit(f"Le port {PS} est déjà pris (un ancien serveur de test ?)")
serveur = subprocess.Popen([sys.executable, os.path.join(RACINE, "main.py")], env=ENV, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
atexit.register(lambda: serveur.poll() is None and serveur.kill())
for _ in range(50):
    try:
        api("/api/version")
        break
    except Exception:  # noqa: BLE001
        time.sleep(0.2)

# Lily, sur un autre appareil, écrit son profil dans le (faux) dépôt GitHub
from stockage import Stock  # noqa: E402
from synchro import Synchro  # noqa: E402
lily = Stock(os.path.join(DONNEES, "_lily"))
lily.choisir_profil("lily", "Lily")
lily.appareil["github"] = {"depot": "test/silencio", "branche": "profils", "jeton": "jeton-lily"}
random.seed(4)
for cle, note in [("m:1018", 8), ("m:496243", 9.5), ("m:843", 9), ("m:290", 6), ("m:275", 8.5), ("m:837", 5), ("m:194662", 7), ("m:11104", 8)]:
    lily.action("journal", {"entree": {"cle": cle, "date": f"2026-{random.randint(1, 11):02d}-{random.randint(1, 28):02d}", "note": note, "critique": "Superbe." if note > 8.5 else ""}})
for c in ("m:329865", "m:11423", "m:30018", "m:46738"):
    lily.action("watchlist", {"cle": c, "val": True})
import base64 as _b64  # noqa: E402
from PIL import Image as _Img  # noqa: E402
import io as _io  # noqa: E402
_buf = _io.BytesIO(); _Img.new("RGB", (96, 96), (190, 60, 90)).save(_buf, "JPEG")
PHOTO_LILY = "data:image/jpeg;base64," + _b64.b64encode(_buf.getvalue()).decode()
lily.action("profil", {"champs": {"photo_perso": PHOTO_LILY}})          # v49 : photo de profil d'une amie
Synchro(lily).cycle()

erreurs = []
_hook = sys.excepthook
def _hook_echec(*a):
    print("Erreurs navigateur au moment de l'échec :", erreurs[-3:])
    try:
        serveur.terminate()
        print("Fin du journal serveur :\n" + "\n".join(serveur.communicate(timeout=10)[0].decode(errors="replace").splitlines()[-40:]))
    except Exception:  # noqa: BLE001
        pass
    _hook(*a)


sys.excepthook = _hook_echec
from playwright.sync_api import sync_playwright  # noqa: E402

TEL = {"viewport": {"width": 390, "height": 844}, "device_scale_factor": 2, "is_mobile": True, "has_touch": True}
PC = {"viewport": {"width": 1440, "height": 900}}


DEBORDE = """() => [...document.querySelectorAll('#vue *')].filter(e => { const st = getComputedStyle(e);
  return /auto|scroll/.test(st.overflowX) && e.scrollWidth > e.clientWidth + 2 && e.offsetParent && !/ff-mc|ff-defile/.test(e.className); }).map(e => e.className).slice(0, 5)
  .concat(document.documentElement.scrollWidth > innerWidth + 2 ? ['page'] : [])"""


def sans_defilement(page, ou):
    d = page.evaluate(DEBORDE)
    assert not d, (f"défilement sur le côté ({ou})", d)


def capture(page, nom, plein=False):
    if plein:          # les blocs des stats se dessinent quand ils approchent de l'écran : on fait défiler la page
        page.evaluate("""async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } window.scrollTo(0, 0); }""")
    page.wait_for_timeout(450)
    page.screenshot(path=os.path.join(CAPT, nom + ".png"), full_page=plein)


def voir_bloc(page, nom):
    page.wait_for_selector(f"[data-bloc={nom}]", state="attached")
    page.evaluate(f"document.querySelector('[data-bloc={nom}]').scrollIntoView({{block: 'center'}})")


with sync_playwright() as p:
    nav = p.chromium.launch()
    tel = nav.new_context(**TEL)
    ICONE = open(os.path.join(RACINE, "extension", "icone-48.png"), "rb").read()
    tel.route("**/favicon.ico", lambda r: r.fulfill(status=200, content_type="image/png", body=ICONE))
    pg = tel.new_page()
    pg.on("console", lambda m: erreurs.append(("tel", m.text)) if m.type == "error" else None)
    pg.on("pageerror", lambda e: erreurs.append(("tel", str(e))))
    pg.on("response", lambda r: print("HTTP", r.status, r.url) if r.status >= 500 else None)
    pg.goto(URL)
    pg.wait_for_selector(".accueil-profil")
    # écran de connexion, puis création du compte (avec un fichier de compte pour les comptes reliés)
    capture(pg, "01_tel_connexion")
    pg.click("[data-o=creer]")
    pg.wait_for_selector("input[name=mot_de_passe2]")
    pg.fill("input[name=nom]", "Etienne")
    pg.fill("input[name=identifiant]", "etienne")
    pg.fill("input[name=mot_de_passe]", "silencio-test-1")
    pg.fill("input[name=mot_de_passe2]", "silencio-test-2")
    pg.click("[type=submit]")
    pg.wait_for_selector("[data-erreur]:not(:empty)")
    pg.fill("input[name=mot_de_passe2]", "silencio-test-1")
    fichier = os.path.join(CAPT, "compte-test.json")
    with open(fichier, "w", encoding="utf-8") as f:
        json.dump({"letterboxd_pseudo": "Haikazan", "imdb_pseudo": "Haika", "imdb_watchlist": "https://www.imdb.com/user/p.x/watchlist", "jeton_github": "jeton-etienne"}, f)
    pg.locator("details.compte-plus summary").first.click()
    pg.set_input_files("[data-fichier]", fichier)
    pg.wait_for_function("document.querySelector('input[name=letterboxd_pseudo]').value === 'Haikazan'")
    os.remove(fichier)
    for d in pg.locator("details.compte-plus").all():
        d.evaluate("x => x.open = true")
    if pg.locator("input[name=depot]").count():
        pg.fill("input[name=depot]", "test/silencio")
    capture(pg, "01b_tel_creer_compte", plein=True)
    pg.click("[type=submit]")
    try:
        pg.wait_for_selector(".bonjour", timeout=8000)
    except Exception:
        print(erreurs, pg.evaluate("[location.hash, !!Silencio.moi, document.querySelector('#vue').innerHTML.slice(0, 300)]"))
        raise
    capture(pg, "02_tel_accueil_vide")

    # un historique réaliste par l'API
    journal = [("m:1018", "2026-11-20", 10, {"type": "cinema", "cinema": "Le Champo", "salle": "1"}, 9.5, ["lily"], True),
               ("m:837", "2026-11-02", 7.5, {"type": "support", "nom": "Blu-ray"}, None, [], False),
               ("m:11220", "2026-10-18", 9, {"type": "plateforme", "nom": "MUBI"}, None, [], True),
               ("m:194662", "2026-09-30", 7, {"type": "plateforme", "nom": "Netflix"}, None, [], False),
               ("m:496243", "2026-07-14", 9.5, {"type": "cinema", "cinema": "MK2 Bibliothèque", "salle": "4"}, 11.9, ["lily", "Louison"], True),
               ("m:290", "2026-05-03", 8, None, None, [], False), ("m:638", "2026-04-11", 9, None, None, [], False),
               ("m:985", "2025-12-24", 7, None, None, [], False), ("m:793", "2025-11-25", 8.5, {"type": "cinema", "cinema": "Le Champo"}, 8, [], False),
               ("m:11104", "2025-10-02", 8.5, None, None, [], False), ("m:843", "2025-06-12", 10, {"type": "cinema", "cinema": "Le Champo"}, 8, ["lily"], True),
               ("m:275", "2025-03-08", 8, None, None, [], False), ("m:6977", "2024-11-25", 9, None, None, [], False),
               ("m:9426", "2024-08-01", 6.5, None, None, [], False), ("m:11423", "2024-05-20", 9, None, None, [], False),
               ("m:46738", "2024-02-14", 8, None, None, [], False), ("m:329865", "2023-12-01", 7.5, None, None, [], False),
               ("m:40000", "2023-06-01", 5, None, None, [], False), ("m:391729", "2023-02-11", 7, None, None, [], False),
               ("m:1018", "2023-01-05", 9.5, None, None, [], False)]
    for cle, date, note, ou, prix, avec, coeur in journal:
        api("/api/action", {"type": "journal", "entree": {"cle": cle, "date": date, "note": note, "ou": ou, "prix": prix, "avec": avec, "coeur": coeur,
                                                           "critique": "Le plus beau rêve d'Hollywood." if cle == "m:1018" and date.startswith("2026") else ""}})
    api("/api/action", {"type": "titre", "cle": "m:1018", "champs": {"citations": ["No hay banda. Il n'y a pas d'orchestre."], "etiquettes": ["lynch", "rêve"], "collection": {"format": "4K UHD", "edition": "Criterion"}, "detail": {"scenario": 9, "image": 10, "musique": 10}}})
    for c in ("m:30018", "m:999001", "t:1920"):
        api("/api/action", {"type": "watchlist", "cle": c, "val": True})
    api("/api/action", {"type": "episodes", "cle": "t:1920", "episodes": [f"1x{i}" for i in range(1, 9)] + ["2x1", "2x2"], "val": True})
    api("/api/action", {"type": "note_saison", "cle": "t:1920", "saison": 1, "note": 9.5})
    api("/api/action", {"type": "note_saison", "cle": "t:1920", "saison": 2, "note": 8})
    for pid, nom, metier in ((5602, "David Lynch", "real"), (137427, "Denis Villeneuve", "real"), (12453, "Wong Kar-wai", "real")):
        api("/api/action", {"type": "favori", "personne": {"id": pid, "nom": nom, "photo": faux_services.chemin(f"p{pid}"), "metier": metier}, "val": True})
    api("/api/action", {"type": "liste", "liste": {"nom": "Lynch, du meilleur au pire", "classee": True, "epinglee": True, "items": ["m:1018", "m:638", "m:793", "m:985"]}})
    api("/api/action", {"type": "liste", "liste": {"nom": "Nuits de Hong Kong", "items": ["m:11220", "m:11104", "m:843"]}})
    api("/api/action", {"type": "profil", "champs": {"bio": "No hay banda.", "banniere": {"cle": "m:1018", "image": faux_services.chemin("fd1018")}}})
    api("/api/action", {"type": "graphique", "graphique": {"titre": "Lynch contre Cronenberg", "mode": "personnes", "personnes": [{"id": 5602, "nom": "David Lynch"}, {"id": 224, "nom": "David Cronenberg"}], "role": "real", "x": "annee", "imdb": True, "profils": [""], "filtres": {}}})
    api("/api/sync", {})
    for _ in range(60):
        b = api("/api/base")
        if not b["manquants"] and b["titres"] and api("/api/etat")["imdb"]["present"]:
            break
        time.sleep(0.5)
    pg.reload()
    pg.wait_for_selector(".bonjour")
    pg.wait_for_selector(".tdb-ligne")
    pg.wait_for_selector("[data-au-cine]:not([hidden]) .vignette", timeout=20000)
    # v24 : l'accueil dans l'ordre voulu (synchro, amis, anniversaires, au cinéma, watchlist, derniers vus)
    ordre = pg.evaluate("[...document.querySelectorAll('[data-blocs] > .section:not([hidden]) h2')].map(h => h.textContent)")
    attendu = [x for x in ["Synchro", "Dernières notes", "Anniversaires", "Au cinéma", "Watchlist", "Derniers vus"] if any(o.startswith(x) for o in ordre)]
    assert [next(x for x in attendu if o.startswith(x)) for o in ordre if any(o.startswith(x) for x in attendu)] == attendu and "Au cinéma" in attendu, ordre
    pg.wait_for_timeout(1200)
    sans_defilement(pg, "accueil")
    capture(pg, "03_tel_accueil", plein=True)
    tdb = api("/api/tableau")["r"]
    assert tdb and set(tdb[0]["plateformes"]) == {"lb", "imdb", "rf", "tmdb"}, tdb[:1]
    # recherche par phrase
    pg.fill("[data-recherche]", "vus au cinéma notés 9+")
    pg.wait_for_selector(".phrase-compris span")
    compris = pg.locator(".phrase-compris span").all_inner_texts()
    assert "au cinéma" in compris and any("9" in c for c in compris), compris
    assert pg.locator(".phrase .vignette[data-cle='m:1018']").count() == 1, "Mulholland Drive vu au cinéma, noté 10"
    capture(pg, "03b_tel_recherche_phrase")
    pg.fill("[data-recherche]", "")

    # ajout rapide : recherche, choix, note par clavier, détails
    pg.click("#barre-bas .plus")
    pg.fill(".modale input[type=search]", "anges")
    pg.wait_for_selector(".modale .res-recherche .ligne")
    capture(pg, "04_tel_ajout_recherche")
    pg.click(".modale .res-recherche .ligne")
    pg.wait_for_selector(".modale .case-note")
    pg.locator(".modale .case-note").nth(7).dblclick()                    # deux appuis rapides = 7,5
    pg.click(".modale .interrupteur")
    pg.fill(".modale [data-cine-recherche]", "Champo")
    pg.wait_for_selector(".modale [data-cine-res] .ligne")
    pg.click(".modale [data-cine-res] .ligne")
    pg.fill(".modale [data-salle]", "1")
    pg.fill(".modale [data-prix]", "9")
    pg.click(".modale [data-version] button[data-v=VO]")
    capture(pg, "05_tel_ajout_formulaire")
    pg.click(".modale .aj-plus")
    pg.evaluate("document.querySelector('.modale .corps-m').scrollTop = 99999")
    pg.wait_for_timeout(300)
    capture(pg, "05b_tel_ajout_plus")
    pg.click(".modale [data-ok]")
    pg.wait_for_timeout(600)
    e = api("/api/etat")
    j = [x for x in e["profil"]["journal"].values() if x.get("cle") == "m:11220" and x.get("date") == time.strftime("%Y-%m-%d")]
    assert j and j[0]["note"] == 7.5 and j[0]["ou"]["cinema"] == "Le Champo" and j[0]["ou"]["salle"] == "1" and j[0]["prix"] == 9 and j[0]["version"] == "VO", j
    assert j[0]["revision"] is True, "revisionnage détecté"
    capture(pg, "06_tel_toast")

    # page film (téléphone), série, personne
    pg.goto(URL + "/#/titre/m:1018")
    pg.wait_for_selector(".ff-tete")
    pg.wait_for_selector(".ff-prix .ff-prix-e")
    pg.wait_for_timeout(900)
    capture(pg, "07_tel_film")
    pg.evaluate("document.head.insertAdjacentHTML('beforeend', '<style id=sans-toast>#toasts{display:none}</style>')")
    capture(pg, "07_tel_film")
    for i, y in enumerate((560, 1270, 1980)):
        pg.evaluate(f"window.scrollTo(0, {y})")
        pg.wait_for_timeout(350)
        capture(pg, f"07{'bcd'[i]}_tel_film")
    pg.evaluate("window.scrollTo(0, 0); document.getElementById('sans-toast').remove()")
    pg.goto(URL + "/#/titre/t:1920")
    pg.wait_for_selector(".saison")
    pg.click(".saison[data-s='2'] .tete")
    pg.wait_for_selector(".episode")
    pg.locator(".episode .coche").nth(2).click()
    pg.wait_for_timeout(400)
    assert "2x3" in api("/api/etat")["profil"]["series"]["t:1920"]["episodes"]
    pg.locator(".saison[data-s='2']").scroll_into_view_if_needed()
    sans_defilement(pg, "série")
    capture(pg, "08_tel_serie")
    # glisser vers la gauche dans le journal : watchlist
    pg.goto(URL + "/#/journal")
    pg.wait_for_selector(".glisse .ligne")
    l = pg.locator(".glisse .ligne").nth(3)
    b = l.bounding_box()
    cle_glisse = l.get_attribute("data-cle")
    y = b["y"] + b["height"] / 2
    l.dispatch_event("pointerdown", {"pointerType": "touch", "clientX": b["x"] + 300, "clientY": y, "pointerId": 1, "isPrimary": True})
    for dx in range(0, 160, 20):
        l.dispatch_event("pointermove", {"pointerType": "touch", "clientX": b["x"] + 300 - dx, "clientY": y, "pointerId": 1, "isPrimary": True})
    l.dispatch_event("pointerup", {"pointerType": "touch", "clientX": b["x"] + 140, "clientY": y, "pointerId": 1, "isPrimary": True})
    pg.wait_for_timeout(600)
    wl = api("/api/etat")["profil"]["watchlist"].get(cle_glisse, {})
    assert wl and not wl.get("x"), ("glisser à gauche → watchlist", cle_glisse, wl)
    sans_defilement(pg, "journal")
    capture(pg, "09_tel_journal")
    # sélection multiple dans le journal : supprimer deux visionnages d'un coup
    avant_j = len([1 for v in api("/api/etat")["profil"]["journal"].values() if not v.get("x")])
    pg.click("[data-selection]")
    lignes_j = pg.locator(".ligne[data-j]:not([data-cle='m:1018'])")
    lignes_j.nth(-1).click(); lignes_j.nth(-2).click()
    capture(pg, "09b_tel_journal_selection")
    pg.click(".barre-selection [data-a=suppr]")
    pg.click(".modale [data-oui]")
    pg.wait_for_timeout(1200)
    apres_j = len([1 for v in api("/api/etat")["profil"]["journal"].values() if not v.get("x")])
    assert apres_j == avant_j - 2, (avant_j, apres_j)
    pg.goto(URL + "/#/envois")
    pg.wait_for_selector(".entete h1")
    pg.wait_for_timeout(500)
    capture(pg, "09c_tel_envois")
    pg.goto(URL + "/#/stats")
    voir_bloc(pg, "distribution")
    pg.wait_for_selector("[data-bloc=distribution] svg")
    pg.wait_for_timeout(900)
    sans_defilement(pg, "stats")
    capture(pg, "10_tel_stats")
    pg.goto(URL + "/#/profil")                     # v24 : la barre du bas mène au profil, le menu est sur le profil
    pg.wait_for_selector(".profil-tete [data-menu]")
    assert pg.locator("#barre-bas a[href='#/profil']").count() == 1, "profil dans la barre du bas"
    pg.click(".profil-tete [data-menu]")
    pg.wait_for_selector(".modale .menu-tel a")
    capture(pg, "10b_tel_menu")
    pg.click(".menu-tel a[href='#/journal']")
    pg.wait_for_url("**/#/journal", timeout=5000)
    pg.goto(URL + "/#/decouvrir/soir")
    pg.wait_for_selector(".grille")
    capture(pg, "11_tel_ce_soir")
    pg.goto(URL + "/#/reglages")
    pg.wait_for_selector(".menu-reglages")
    capture(pg, "12_tel_reglages")
    pg.goto(URL + "/#/reglages/affichage")
    pg.wait_for_selector("[data-plat]")
    avant_8 = 8 in (api("/api/etat")["profil"]["profil"]["reglages"].get("plateformes") or [])
    pg.click("[data-plat='8']")
    pg.wait_for_timeout(400)
    assert (8 in api("/api/etat")["profil"]["profil"]["reglages"]["plateformes"]) != avant_8, "abonnement coché / décoché"
    if avant_8:
        pg.click("[data-plat='8']")
        pg.wait_for_timeout(400)
    capture(pg, "12b_tel_reglages_affichage")
    # Letterboxd, IMDb, Refract : Silencio maître
    ec = api("/api/etat")
    assert ec["compte"]["connecte"] and ec["compte"]["id"] == "etienne" and ec["plateformes"]["lb"]["pseudo"] == "Haikazan" \
        and ec["plateformes"]["imdb"]["pseudo"] == "Haika", ec["compte"]
    pg.goto(URL + "/#/reglages/compte")
    pg.wait_for_selector("[data-mdp]")
    capture(pg, "12d_tel_compte", plein=True)
    # compléter les films importés
    api("/api/action", {"type": "import", "sections": {"journal": {"lbimport0001": {"cle": "m:275", "date": "2015-06-01", "note": 8, "revision": False},
                                                                   "imimport0002": {"cle": "m:837", "date": "2019-03-04", "note": 7, "revision": False, "approx": True}},
                                                       "titres": {"m:30018": {"vu": True}}}, "libelle": "Import test"})
    pg.goto(URL + "/#/reglages/completer")
    pg.wait_for_selector("[data-commencer]")
    capture(pg, "12e_tel_completer")
    pg.click("[data-cf] button[data-v=lieu]")                  # seulement les visionnages sans lieu
    pg.wait_for_selector("[data-cf] button[data-v=lieu].actif")
    champo_avant = sum(1 for v in api("/api/etat")["profil"]["journal"].values() if (v.get("ou") or {}).get("cinema") == "Le Champo")
    pg.click("[data-commencer]")
    pg.wait_for_selector(".modale [data-garder]")
    titre_m = pg.inner_text(".modale h2")
    assert titre_m.startswith("Compléter, 1 sur"), titre_m
    capture(pg, "12f_tel_completer_film")
    pg.click(".modale [data-garder]")
    pg.wait_for_function("document.querySelector('.modale h2') && document.querySelector('.modale h2').textContent.startsWith('Compléter, 2 sur')")
    pg.click(".modale [data-cine]")
    pg.fill(".modale [data-cine-recherche]", "Le Champo")
    pg.wait_for_timeout(500)
    pg.click(".modale [data-ok]")
    pg.wait_for_function("!document.querySelector('.modale h2') || document.querySelector('.modale h2').textContent.startsWith('Compléter, 3 sur')")
    ent = api("/api/etat")["profil"]
    champo_apres = sum(1 for v in ent["journal"].values() if (v.get("ou") or {}).get("cinema") == "Le Champo")
    assert ent["profil"]["reglages"].get("completes") and champo_apres == champo_avant + 1, "complété"
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(400)
    pg.goto(URL + "/#/reglages/plateformes")
    pg.wait_for_selector("[data-lb-pseudo]")
    pg.fill("[data-lb-pseudo]", "etienne")
    pg.press("[data-lb-pseudo]", "Tab")
    pg.wait_for_timeout(1200)
    pg.fill("[data-rf-cle]", "rfk_test")
    pg.click("[data-rf-ok]")
    pg.wait_for_timeout(2500)
    e = api("/api/etat")["plateformes"]
    assert e["rf"]["connecte"] and e["rf"]["nom_compte"] == "etienne" and e["lb"]["pseudo"] == "etienne", e["rf"]
    for _ in range(30):
        if api("/api/etat")["plateformes"]["rf"]["envoye"] > 3:
            break
        time.sleep(0.5)
    assert api("/api/etat")["plateformes"]["rf"]["envoye"] > 3, "Refract : envois"
    pg.goto(URL + "/#/reglages/plateformes")
    pg.wait_for_selector("[data-pf=rf]")
    capture(pg, "12c_tel_plateformes", plein=True)
    try:
        api("/api/ext/ops?p=lb")
        raise AssertionError("sans code d'appairage, l'extension doit être refusée")
    except urllib.error.HTTPError as er:
        assert er.code == 403
    jeton = api("/api/etat")["plateformes"]["jeton"]
    api("/api/plateformes/depart", {"plateforme": "lb", "vide": True})
    api("/api/plateformes/depart", {"plateforme": "imdb", "vide": True})
    # l'extension (background.js) avec une fausse API Firefox : elle lit les opérations et rend ses résultats
    pe = tel.new_page()
    pe.goto(URL + "/extension/LISEZMOI.html")
    pe.evaluate("""() => {
      const store = {}, ecoutes = [];
      globalThis.browser = {
        storage: { local: { get: async d => ({ ...d, ...JSON.parse(JSON.stringify(store)) }), set: async o => { Object.assign(store, o); } } },
        alarms: { clear: async () => {}, create() {}, onAlarm: { addListener() {} } },
        runtime: { onInstalled: { addListener() {} }, onStartup: { addListener() {} }, onMessage: { addListener(f) { ecoutes.push(f); } }, openOptionsPage: async () => {},
                   getManifest: () => ({ version: "1.11.0" }), getPlatformInfo: async () => ({ os: "android" }), getBrowserInfo: async () => ({ name: "Firefox", version: "145.0" }) },
        tabs: { query: async () => [{ id: 1, status: "complete" }], create: async () => ({ id: 2 }), get: async () => ({ status: "complete" }), remove: async () => {},
                onUpdated: { addListener() {}, removeListener() {} },
                sendMessage: async (id, m) => ({ cache: {}, bloque: "", resultats: m.ops.map(o => ({ id: o.id, cle: o.cle, action: o.action, valeur: o.valeur, titre: o.titre,
                  etat: o.sorte === "critique" ? "manuel" : "ok", lien: o.sorte === "critique" ? "https://www.imdb.com/review/create/?tconst=" + o.imdb : undefined,
                  ref: o.sorte === "liste" ? "ls9" : undefined })) }) },
        scripting: { executeScript: async () => [] },
        cookies: { get: async () => ({ value: "tok" }), getAll: async () => [{ name: "x" }] },
        webRequest: { onBeforeRequest: { addListener() {} } }
      };
      window.__msg = m => ecoutes[0](m);
      // IMDb tourne dans l'extension (sans onglet) ; Letterboxd passe par un onglet caché
      window.__onglets = [];
      globalThis.__silencioExec = {
        lb: async ops => ({ resultats: ops.map(o => ({ id: o.id, cle: o.cle, action: o.action, valeur: o.valeur, titre: o.titre, etat: "ok" })), cache: {} }),
        imdb: async ops => ({ resultats: ops.map(o => ({ id: o.id, cle: o.cle, action: o.action, valeur: o.valeur, titre: o.titre, etat: "ok" })) })
      };
      const envoi = browser.tabs.sendMessage;
      browser.tabs.sendMessage = async (id, m) => {
        if (m.type === "silencio-diagnostic") return { etapes: [{ etat: "ok", texte: "Connecté à Letterboxd en tant que " + m.ctx.pseudo }, { etat: m.complet ? "ok" : "info", texte: "Watchlist : ajout" }] };
        window.__onglets.push(m.p); return envoi(id, m); };
    }""")
    pe.add_script_tag(path=os.path.join(RACINE, "extension", "background.js"))
    pe.evaluate("async j => await window.__msg({ type: 'reglages', valeurs: { adresse: location.origin, jeton: j } })", jeton)
    # IMDb par défaut « un clic par action » : rien ne part tout seul, la fenêtre de l'extension liste les actions
    bilan = pe.evaluate("async () => await window.__msg({ type: 'synchroniser' })")
    assert bilan["imdb"].get("a_reporter", 0) > 0 and not bilan["imdb"].get("fait") and bilan["imdb"]["mode"] == "clic", bilan["imdb"]
    etat_ext = pe.evaluate("async () => await window.__msg({ type: 'etat' })")
    un = etat_ext["attente"]["imdb"][0]
    r1 = pe.evaluate("async id => await window.__msg({ type: 'executer-un', p: 'imdb', id })", un["id"])
    assert r1["ok"], r1
    etat_ext = pe.evaluate("async () => await window.__msg({ type: 'etat' })")
    assert un["id"] not in [o["id"] for o in etat_ext["attente"]["imdb"]], "action envoyée d'un clic"
    api("/api/reglages", {"modes_ext": {"imdb": "auto"}})
    for i in range(4):                          # jusqu'à 40 actions par passage (v23 : plus de plafond arbitraire)
        bilan = pe.evaluate("async () => await window.__msg({ type: 'synchroniser' })")
        assert (i > 0 or bilan["lb"].get("fait", 0) >= 1) and bilan["lb"].get("fait", 0) <= 40 and bilan["imdb"].get("fait", 0) <= 40, bilan
    pl = api("/api/etat")["plateformes"]
    assert pl["lb"]["envoye"] >= 4 and pl["imdb"]["envoye"] >= 4 and pl["extension_vue"].get("lb"), pl["lb"]
    onglets = pe.evaluate("window.__onglets")
    assert "imdb" not in onglets and "lb" in onglets, f"IMDb sans onglet, Letterboxd par un onglet caché : {onglets}"
    etat_ext = pe.evaluate("async () => await window.__msg({ type: 'etat' })")
    assert etat_ext["quota"]["lb"]["n"] >= 4, etat_ext["quota"]
    # un film ajouté dans Silencio : la veille de l'extension le voit et l'envoie sans attendre le prochain tour
    for _ in range(6):
        pe.evaluate("async () => await window.__msg({ type: 'synchroniser' })")
    assert api("/api/ext/bonjour", entetes={"X-Silencio-Jeton": jeton})["a_faire"]["lb"] == 0
    api("/api/action", {"type": "journal", "entree": {"cle": "m:40000", "date": "2026-11-25", "note": 6}})
    api("/api/action", {"type": "journal", "entree": {"cle": "m:391729", "date": "2026-11-25", "note": 7}})
    assert api("/api/ext/bonjour", entetes={"X-Silencio-Jeton": jeton})["a_faire"]["lb"] >= 2
    time.sleep(21)
    pe.evaluate("async () => await window.__msg({ type: 'veille' })")     # la 1re fois : Silencio vient d'apparaître
    etat_v = pe.evaluate("async () => await window.__msg({ type: 'etat' })")
    assert etat_v["apresLancement"] > 0 and not etat_v["silencioAbsent"], "synchro prévue 2 minutes après le lancement de Silencio"
    pe.evaluate("async () => await window.__msg({ type: 'veille' })")
    assert api("/api/ext/bonjour", entetes={"X-Silencio-Jeton": jeton})["a_faire"]["lb"] == 0, "envoi juste après l'ajout"
    etat_ext = pe.evaluate("async () => await window.__msg({ type: 'etat' })")
    assert etat_ext["journal"] and etat_ext["dernier"]["bilan"]["lb"], etat_ext["journal"][:3]
    # Tester la synchro (test complet) : Silencio teste TMDB, Refract, GitHub ; l'extension, Letterboxd et IMDb
    miroirs_avant = {p: api("/api/etat")["plateformes"][p]["envoye"] for p in ("lb", "imdb", "rf")}
    n_rf = len(faux_services.REFRACT)
    pg.goto(URL + "/#/reglages/test")
    pg.wait_for_selector("[data-lancer]")
    pg.click("[data-lancer='1']")
    pg.click(".modale [data-oui]")
    for _ in range(60):
        d = api("/api/diagnostic")["etat"]
        if d and d["fini_serveur"]:
            break
        time.sleep(0.5)
    assert api("/api/ext/bonjour", entetes={"X-Silencio-Jeton": jeton})["diagnostic"]["complet"], "l'extension reçoit la demande"
    pe.evaluate("async () => await window.__msg({ type: 'veille' })")
    d = api("/api/diagnostic")["etat"]
    assert d["fini"] and d["ext"] and d["ext"]["env"]["android"], d.get("attente_ext")
    txt = d["texte"]
    print(txt)
    for attendu in ("RAPPORT SILENCIO", "Refract (par son API)", "TMDB (ton compte)", "Letterboxd (par l'extension)", "IMDb (par l'extension)",
                    "Compte TMDB pas relié", "[OK] Note : retrait", "[OK] Jeton GitHub accepté", "Android", "[OK] Journal : visionnage supprimé"):
        assert attendu in txt, attendu
    assert not api("/api/ext/bonjour", entetes={"X-Silencio-Jeton": jeton}).get("diagnostic"), "demande retirée après la réponse"
    assert {p: api("/api/etat")["plateformes"][p]["envoye"] for p in ("lb", "imdb", "rf")} == miroirs_avant, "le test ne touche pas aux envois"
    rf_test = [x for x in faux_services.REFRACT[n_rf:] if x[0] != "GET"]
    assert ("PUT", "/watchlist/rf-m-6", {}, None) in [(a, b, c, None) for a, b, c, _ in rf_test] and any(x[0] == "DELETE" and x[1] == "/history/movies/play-1" for x in rf_test), rf_test
    pg.wait_for_selector("[data-copier]")
    capture(pg, "12d_tel_test_synchro", plein=True)
    pe.close()
    pg.goto(URL + "/#/profil")
    pg.wait_for_selector(".profil-tete")
    pg.wait_for_timeout(600)
    capture(pg, "13_tel_profil")
    api("/api/action", {"type": "watchlist", "cle": "m:329865", "val": True})   # « Premier Contact » quitte Netflix (faux JustWatch)
    pg.goto(URL + "/#/watchlist")
    pg.reload()
    pg.wait_for_selector(".carte-wl")
    pg.wait_for_selector(".carte-wl.depart", timeout=15000)              # v25 : « Premier Contact » quitte Netflix
    assert "Quitte Netflix" in pg.inner_text(".carte-wl.depart"), "départ du streaming signalé"
    # v26 : une seule fenêtre pour l'humeur, la priorité, « conseillé par » et la raison
    pg.locator("[data-modifier]").first.click()
    pg.wait_for_selector(".modale .fwl")
    pg.click(".modale [data-h='Chill']")
    pg.click(".modale [data-prio] button[data-v='1']")
    pg.locator(".modale [data-g]").first.click()
    pg.fill(".modale [data-raison]", "pour un dimanche")
    pg.click(".modale [data-ok]")
    pg.wait_for_timeout(600)
    wl = api("/api/etat")["profil"]["watchlist"]
    assert any(v.get("humeurs") == ["Chill"] and v.get("prio") == 1 and v.get("conseil") and v.get("note") == "pour un dimanche" for v in wl.values()), wl
    pg.wait_for_selector(".wl-bloc h2")
    assert pg.locator(".wl-bloc h2").first.inner_text().startswith("Chill"), "watchlist rangée par humeur"
    capture(pg, "14_tel_watchlist")
    pg.click("[data-dispo]")
    pg.wait_for_timeout(800)
    pg.goto(URL + "/#/listes")
    pg.wait_for_selector(".ligne-liste")
    capture(pg, "15_tel_listes")
    pg.goto(URL + "/#/listes/auto/cinema")
    pg.wait_for_selector(".grille .vignette")
    capture(pg, "15b_tel_liste_cinema")
    pg.click("[data-vraie]")
    pg.wait_for_timeout(700)
    vraies = [l for l in api("/api/etat")["profil"]["listes"].values() if l.get("auto") == "cinema"]
    assert vraies and "m:1018" in vraies[0]["items"], vraies
    assert api("/api/synchroniser", {})["ok"]
    pg.goto(URL + "/#/decouvrir")
    pg.wait_for_selector(".raccourcis-decouvrir")
    pg.wait_for_timeout(900)
    capture(pg, "16_tel_decouvrir", plein=True)
    pg.goto(URL + "/#/personne/5602")
    pg.wait_for_selector(".pers-banniere")
    pg.wait_for_timeout(700)
    capture(pg, "17_tel_personne")
    # v27 : favori à niveaux depuis la page personne
    pg.click(".pers-banniere [data-niveau='2']")
    pg.wait_for_timeout(600)
    fav = api("/api/etat")["profil"]["favoris"]
    assert any(v.get("niveau") == 2 for v in fav.values()), fav
    pg.goto(URL + "/#/profil?o=personnes")
    pg.wait_for_selector(".fav-niveau, .fav-groupe, [class*=fav-]")
    capture(pg, "17b_tel_profil_personnes")
    pg.goto(URL + "/#/profil?o=wrapped")
    pg.wait_for_selector("[class*=wm-]")
    capture(pg, "17c_tel_profil_wrapped")
    # v27 : tirage au sort avec plateforme, humeur, tag, durée, genre
    pg.goto(URL + "/#/")
    pg.wait_for_selector("[data-tirage]", timeout=10000)
    pg.click("[data-tirage]")
    pg.wait_for_selector(".modale")
    pg.wait_for_timeout(800)
    capture(pg, "17d_tel_tirage")
    pg.keyboard.press("Escape")
    pg.goto(URL + "/#/wrapped/2026")
    try:
        pg.wait_for_selector(".w-carte", timeout=8000)
    except Exception:
        print("ERREURS", erreurs); raise
    for k in range(5):
        pg.wait_for_timeout(500)
        capture(pg, f"18_tel_wrapped_{k}")
        pg.click("[data-w-suiv]")
    pg.wait_for_timeout(8000)                       # plus de minuterie : la page ne change pas toute seule
    assert pg.inner_text("[data-w-pos]").startswith("6 /"), pg.inner_text("[data-w-pos]")
    pg.click("[data-w-prec]")
    assert pg.inner_text("[data-w-pos]").startswith("5 /")
    pg.goto(URL + "/#/stats?o=personnes")
    voir_bloc(pg, "personnes")
    pg.wait_for_selector("[data-bloc=personnes]")
    pg.wait_for_timeout(700)
    capture(pg, "19_tel_stats_personnes")

    # ---------------------------------------------------------------- PC
    pc = nav.new_context(**PC)
    pc.route("**/favicon.ico", lambda r: r.fulfill(status=200, content_type="image/png", body=ICONE))
    pc.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(status=200, content_type="image/png", body=ICONE))
    pc.route("https://a.ltrbxd.com/**", lambda r: r.fulfill(status=200, content_type="image/png", body=ICONE))
    pp = pc.new_page()
    pp.on("console", lambda m: erreurs.append(("pc", m.text)) if m.type == "error" else None)
    pp.on("pageerror", lambda e: erreurs.append(("pc", str(e))))
    pp.goto(URL + "/#/")
    pp.wait_for_selector(".bonjour")
    pp.wait_for_selector(".tdb-ligne")
    pp.wait_for_timeout(1500)
    capture(pp, "20_pc_accueil")
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector(".ff-tete")
    pp.wait_for_selector("[data-envoi] .ff-pf")
    pp.wait_for_timeout(1200)
    capture(pp, "21_pc_film")
    pp.locator("[data-envoi]").scroll_into_view_if_needed()
    pp.evaluate("document.querySelectorAll('.ff-pf').forEach(d => d.open = true)")
    pp.wait_for_timeout(300)
    capture(pp, "21b_pc_film_envoi")
    # anneau : toucher ouvre la fenêtre « Ta note » ; annulation au clavier
    assert not pp.locator(".ff-note .zone-rangee:visible").count(), "plus de rangée 1-10 sous l'anneau"
    pp.click(".ff-note .anneau")
    pp.wait_for_selector(".modale .case-note")
    capture(pp, "21c_pc_fenetre_note")
    pp.locator(".modale .case-note").nth(8).click()
    pp.wait_for_timeout(900)
    assert api("/api/etat")["profil"]["titres"]["m:1018"]["note"] == 9
    pp.keyboard.press("z")
    pp.wait_for_timeout(500)
    assert api("/api/etat")["profil"]["titres"]["m:1018"]["note"] == 10, "annulation"
    pp.goto(URL + "/#/personne/5602")
    pp.wait_for_selector(".pers-banniere")
    pp.wait_for_timeout(1500)
    capture(pp, "22_pc_personne")
    pp.screenshot(path=os.path.join(CAPT, "22b_pc_personne_long.png"), full_page=True)
    pp.goto(URL + "/#/stats?o=chiffres")                                  # v27 : records, contre le public, Top 250
    voir_bloc(pp, "records")
    pp.wait_for_selector("[data-bloc=records] .records")
    voir_bloc(pp, "contre_public")
    pp.wait_for_selector("[data-bloc=contre_public] svg")
    voir_bloc(pp, "top250")
    pp.wait_for_selector("[data-bloc=top250] .t250", timeout=15000)
    pp.locator("[data-bloc=records]").scroll_into_view_if_needed()
    pp.wait_for_timeout(600)
    pp.screenshot(path=os.path.join(CAPT, "23c_pc_stats_chiffres.png"), full_page=True)
    pp.goto(URL + "/#/stats?o=gouts")
    voir_bloc(pp, "pays")
    pp.wait_for_selector("[data-bloc=pays] svg")
    pp.wait_for_timeout(1500)
    capture(pp, "23_pc_stats")
    # v25 : les stats en une phrase (page Stats et recherche de l'accueil)
    lu = pp.evaluate("""() => ["la moyenne des films d'horreur entre 2000 et 2020 avec une courbe", "mes 5 meilleurs films de Lynch", "horreur contre comédie depuis 2010",
      "les réalisateurs que je note le mieux", "combien de films au cinéma en 2026", "Mulholland Drive"].map(q => { const r = Silencio.statsPhrase(q); return r && { dim: r.dim, mes: r.mesure, cl: r.classement, n: r.series.length, compris: r.compris }; })""")
    assert lu[0]["dim"] == "annee" and "horreur" in lu[0]["compris"] and "sortis entre 2000 et 2020" in lu[0]["compris"], lu[0]
    assert lu[1]["cl"]["cible"] == "film" and lu[1]["cl"]["n"] == 5 and any("Lynch" in c for c in lu[1]["compris"]), lu[1]
    assert lu[2]["n"] == 2 and "sortis depuis 2010" in lu[2]["compris"], lu[2]
    assert lu[3]["cl"]["cible"] == "real" and lu[3]["cl"]["sens"] == -1, lu[3]
    assert lu[4]["mes"] == "nb" and "au cinéma" in lu[4]["compris"] and "vus en 2026" in lu[4]["compris"], lu[4]
    assert lu[5] is None, "un titre de film n'est pas une question de stats"
    pp.fill("[data-sp-q]", "moyenne des drames par décennie")
    pp.wait_for_selector("[data-sp-res] .sp-carte .barres-h, [data-sp-res] .sp-carte svg", timeout=8000)
    pp.click("[data-sp-res] [data-sp-epingler]")
    pp.wait_for_timeout(500)
    assert any(g.get("phrase") for g in api("/api/etat")["profil"]["graphiques"].values()), "graphique en phrase épinglé"
    capture(pp, "46_pc_stats_phrase")
    # v49 : fautes de frappe et personnes croisées (« moyenne des films de Spielberg avec Tom Hanks »)
    r = pp.evaluate("""() => { const r = Silencio.statsPhrase("moyenn des film de lynhc avec naomi wats"); return r && { compris: r.compris, corr: r.corrections, n: r.series.length }; }""")
    assert r and any("lynch" in (c or "").lower() for c in r["compris"]) and any("watts" in (c or "").lower() for c in r["compris"]), ("personnes croisées comprises malgré les fautes", r)
    assert r["corr"], ("corrections signalées", r)
    pp.fill("[data-sp-q]", "moyenn des film de lynhc avec naomi wats")
    pp.wait_for_selector("[data-sp-res] .sp-corr", timeout=8000)
    pp.wait_for_selector("[data-sp-res] .sp-films .ligne, [data-sp-res] .sp-films a", timeout=8000)
    capture(pp, "46b_pc_stats_phrase_fautes")
    pp.fill("[data-sp-q]", "moy")
    pp.wait_for_timeout(400)
    assert pp.locator("[data-sp-sugg]").count() > 0, "suggestions pendant la frappe"
    # v49 : frise des années de sortie
    pp.goto(URL + "/#/stats?o=annees")
    pp.wait_for_selector(".frise-an:not(.vide)", timeout=8000)
    an = pp.locator(".frise-an:not(.vide)").first
    num = an.get_attribute("data-an")
    an.click()
    pp.wait_for_selector(".frise-detail h3", timeout=5000)
    assert pp.locator(".frise-detail h3").inner_text().strip() == num, "clic sur une année : ses films"
    assert pp.locator(".frise-detail a, .frise-detail .ligne").count() > 0, "films de l'année listés"
    capture(pp, "48_pc_stats_annees")
    # v49 : « + Liste » dans la fenêtre de notation
    lid0 = next(iter(k for k, v in api("/api/etat")["profil"]["listes"].items() if not v.get("x") and not v.get("auto") and not v.get("regles")), None)
    pp.evaluate("Silencio.ouvrirAjout('m:1018')")
    pp.wait_for_selector(".modale [data-aj-plus-liste]", timeout=6000)
    pp.click(".modale [data-aj-plus-liste]")
    try:
        pp.wait_for_selector(".modale [data-aj-listes-choix]:not([hidden])", timeout=4000)
    except Exception:
        print("DEBUG erreurs", erreurs, pp.locator(".modale").count(), pp.evaluate("document.querySelector('.modale [data-aj-listes]')?.outerHTML?.slice(0,400)"))
        raise
    pp.fill(".modale [data-aj-nl]", "Test v49")
    pp.click(".modale [data-aj-creer]")
    pp.wait_for_timeout(1200)
    assert any(v.get("nom") == "Test v49" and "m:1018" in v.get("items", []) for v in api("/api/etat")["profil"]["listes"].values()), "liste créée depuis la notation"
    if lid0:
        pp.click(".modale [data-aj-plus-liste]")
        pp.check(f".modale [data-aj-lc='{lid0}']")
        pp.wait_for_timeout(1200)
        assert "m:1018" in api("/api/etat")["profil"]["listes"][lid0]["items"], "film ajouté à une liste existante"
    capture(pp, "49_pc_ajout_listes")
    pp.keyboard.press("Escape")
    pp.wait_for_timeout(400)
    pp.goto(URL + "/#/")
    pp.wait_for_selector("[data-recherche]")
    pp.fill("[data-recherche]", "mes 5 meilleurs films de Lynch")
    pp.wait_for_selector("[data-resultats] .sp-top .ligne", timeout=8000)
    capture(pp, "47_pc_accueil_phrase")
    pp.fill("[data-recherche]", "")
    pp.screenshot(path=os.path.join(CAPT, "23b_pc_stats_long.png"), full_page=True)
    pp.goto(URL + "/#/labo")
    pp.wait_for_selector(".labo")
    pp.fill("[data-chercher-p]", "lynch")
    try:
        pp.wait_for_selector("[data-res-p] .ligne", timeout=6000)
    except Exception:
        capture(pp, "dbg_labo")
        print("DBG labo :", repr(pp.input_value("[data-chercher-p]")), repr(pp.inner_text("[data-res-p]")), pp.evaluate("Object.keys(Silencio.base?.pers || {}).length"), pp.evaluate("location.hash"))
        pp.fill("[data-chercher-p]", "")
        pp.type("[data-chercher-p]", "lynch")
    pp.click("[data-res-p] .ligne")
    pp.fill("[data-chercher-p]", "coen")
    pp.locator("[data-res-p] .ligne").first.click()
    pp.wait_for_timeout(800)
    capture(pp, "24_pc_labo_personnes")
    pp.click("[data-mode] button[data-v=agrege]")
    pp.select_option("[data-c=dim]", "decennie")
    pp.select_option("[data-c=mes]", "moy_note")
    pp.click("[data-vue] button[data-v=courbe]")
    pp.click("[data-profils] [data-p=lily]")
    pp.wait_for_timeout(700)
    capture(pp, "25_pc_labo_comparaison")
    pp.click("[data-mode] button[data-v=nuage]")
    pp.wait_for_timeout(700)
    capture(pp, "26_pc_labo_nuage")
    pp.goto(URL + "/#/profil?o=films")
    pp.wait_for_selector(".profil-tete")
    pp.click("[data-vue] button[data-v=tableau]")
    pp.wait_for_timeout(500)
    capture(pp, "27_pc_profil_tableau")
    pp.goto(URL + "/#/liste/" + [k for k, v in api("/api/etat")["profil"]["listes"].items() if v.get("nom", "").startswith("Lynch")][0])
    pp.wait_for_selector(".classement .ligne")
    capture(pp, "28_pc_liste_classee")
    pp.goto(URL + "/#/annee/2026")
    pp.wait_for_selector(".chiffres")
    pp.wait_for_timeout(600)
    capture(pp, "29_pc_annee")
    pp.goto(URL + "/#/decouvrir/commune")
    pp.wait_for_selector(".puces")
    capture(pp, "30_pc_commune")
    pp.goto(URL + "/#/amis")
    pp.wait_for_selector(".entete")
    capture(pp, "31_pc_amis")
    pp.keyboard.press("n")
    try:
        pp.wait_for_selector(".modale.ouverte input[type=search]", timeout=5000)
    except Exception:
        print(erreurs, pp.evaluate("[document.activeElement.outerHTML.slice(0,120), document.querySelectorAll('.modale').length, location.hash]"))
        raise
    pp.keyboard.type("parasite")
    pp.wait_for_selector(".modale .res-recherche .ligne")
    pp.keyboard.press("Enter")
    pp.wait_for_selector(".modale .case-note")
    pp.keyboard.press("8")
    pp.keyboard.press(".")
    capture(pp, "32_pc_ajout_clavier")
    pp.keyboard.press("Enter")
    pp.wait_for_timeout(600)
    assert any(x.get("cle") == "m:496243" and x.get("note") == 7.5 and x.get("date") == time.strftime("%Y-%m-%d") for x in api("/api/etat")["profil"]["journal"].values()), "ajout au clavier"
    pp.goto(URL + "/#/notifs")
    pp.wait_for_selector(".entete")
    capture(pp, "33_pc_notifs")
    # ---- v21 : notes détaillées (nouveaux critères, « non noté »), stats Critères et Cinémas, abonnement
    api("/api/action", {"type": "titre", "cle": "m:1018", "champs": {"detail": {"scenario": 9, "image": 10, "musique": 10, "montage": 8, "decors": 9, "costumes": 0, "originalite": 10}}})
    api("/api/action", {"type": "titre", "cle": "m:793", "champs": {"detail": {"image": 8, "musique": 9, "montage": 7, "originalite": 9}}})
    api("/api/action", {"type": "titre", "cle": "m:638", "champs": {"detail": {"image": 7, "musique": 8, "montage": 6, "originalite": 8}}})
    api("/api/action", {"type": "titre", "cle": "m:985", "champs": {"detail": {"image": 9, "musique": 7, "montage": 9, "originalite": 10}}})
    pp.goto(URL + "/#/stats?o=criteres")
    pp.reload()
    voir_bloc(pp, "crit_moy")
    pp.wait_for_selector("[data-bloc=crit_moy] .barre-h")
    try:                                  # v49 : la page s'ouvre d'abord avec la copie gardée, puis se met à jour
        pp.wait_for_function("document.querySelectorAll('[data-bloc=crit_moy] .barre-h').length >= 4", timeout=8000)
    except Exception:
        voir_bloc(pp, "crit_moy"); pp.wait_for_timeout(1500)
    assert pp.locator("[data-bloc=crit_moy] .barre-h").count() >= 4, "moyennes par critère"
    capture(pp, "34_pc_stats_criteres", plein=True)
    api("/api/action", {"type": "abonnement", "abonnement": {"nom": "Pathé", "prix": 21.9, "debut": "2026-09", "fin": "", "sauf": ["2026-10"]}})
    pp.goto(URL + "/#/stats?o=cinemas")
    pp.reload()
    voir_bloc(pp, "cines")
    pp.wait_for_selector("[data-bloc=cines] .cines-l .ligne")
    voir_bloc(pp, "depenses")
    pp.wait_for_selector("[data-bloc=depenses] .chiffres")
    for _ in range(3):
        try:
            pp.wait_for_function("/Pathé[\\s\\S]*€|€[\\s\\S]*Pathé/.test(document.querySelector('[data-bloc=depenses]')?.innerText || '')", timeout=6000)
            break
        except Exception:
            voir_bloc(pp, "depenses")
    txt = pp.evaluate("document.querySelector('[data-bloc=depenses]')?.innerText || ''")
    assert "Pathé" in txt and "€" in txt, txt[:200]
    capture(pp, "35_pc_stats_cinemas", plein=True)
    pp.click("[data-bloc=cines] .cines-l .ligne")
    voir_bloc(pp, "cine_un")
    pp.wait_for_selector("[data-bloc=cine_un] [data-salles] .barre-h")
    capture(pp, "36_pc_stats_un_cinema", plein=True)
    # recherche avancée
    pp.goto(URL + "/#/avancee")
    pp.wait_for_selector(".rech-grille")
    pp.select_option("[data-f=crit]", "image")
    pp.wait_for_selector("[data-f=critMin]")
    pp.select_option("[data-f=critMin]", "9")
    pp.wait_for_timeout(300)
    n = pp.locator("[data-g] .vignette").count()
    assert n == 2, ("photographie ≥ 9 : Mulholland Drive et Eraserhead", n)
    capture(pp, "37_pc_recherche_avancee")
    # fiche : anecdotes, bande originale, similaires, partage
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector("[data-anecdotes]:not([hidden]) .anec li")
    pp.wait_for_selector("[data-bo]:not([hidden]) .bo-liens a")
    assert "Lynch a écrit" in pp.inner_text("[data-anecdotes]")
    assert pp.locator("[data-similaires]").count() == 0, "films similaires retirés de la fiche"
    # notes détaillées : moyenne à côté de ta note, et modification d'un coup
    pp.click(".ff-crit-c")
    pp.wait_for_selector(".modale .points10")
    pp.locator(".modale .points10").first.locator("button").nth(5).click()
    pp.click(".modale [data-ok]")
    pp.wait_for_timeout(600)
    det = api("/api/etat")["profil"]["titres"]["m:1018"]["detail"]
    assert 6 in det.values(), ("notes détaillées modifiées depuis la fiche", det)
    # v26 : « Modifier » à côté de Vu et Coup de cœur ouvre tout (note, séance, notes détaillées…)
    pp.click("[data-modifier-tout]")
    pp.wait_for_selector(".modale [data-mini-notes]", state="attached")
    pp.keyboard.press("Escape")
    pp.wait_for_timeout(300)
    if pp.locator(".modale").count():
        pp.locator(".modale .fermer, .modale [data-fermer]").first.click()
    # cohérence des notes (écart d'au moins 0,5 avec la moyenne détaillée)
    api("/api/action", {"type": "titre", "cle": "m:1018", "champs": {"detail": {"scenario": 6, "jeu": 6, "image": 7}}})
    pp.goto(URL + "/#/reglages/coherence")
    pp.reload()
    pp.wait_for_selector("[data-coherence] [data-mettre='m:1018']")
    capture(pp, "48_pc_coherence")
    pp.select_option("[data-coherence] [data-autre='m:1018']", "7")
    pp.wait_for_timeout(600)
    assert api("/api/etat")["profil"]["titres"]["m:1018"]["note"] == 7, "note choisie librement"
    pp.reload()
    pp.wait_for_timeout(900)
    assert not pp.locator("[data-coherence] [data-mettre='m:1018']").count(), "un film traité n'est plus reproposé"
    # récap du mercredi : une seule notification avec les nouveautés de la semaine
    rec = api("/api/recap-mercredi")
    assert rec.get("texte") and "Le Film Nouveau" in rec["texte"], rec
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector("[data-anecdotes]:not([hidden])")
    pp.wait_for_selector("[data-repartition]:not([hidden]) .histo", timeout=10000)   # v27 : notes du public
    assert pp.locator(".ff-rang").count(), "ton classement de ce film"
    pp.click("[data-tech] summary")
    pp.wait_for_function("document.querySelector('[data-tech]').textContent.includes('Format')", timeout=8000)
    pp.wait_for_selector("[data-detail-moy] b")
    pp.wait_for_timeout(800)
    capture(pp, "38_pc_fiche_enrichie", plein=True)
    pp.click("[data-plus-film]")
    pp.click(".modale [data-a=partager]")
    pp.wait_for_selector(".modale [data-canvas]")
    pp.wait_for_timeout(800)
    capture(pp, "39_pc_partage")
    pp.keyboard.press("Escape")
    # ouvrir un lien IMDb dans Silencio
    pp.goto(URL + "/#/ouvrir?url=" + urllib.parse.quote("https://www.imdb.com/title/tt0166924/"))
    pp.wait_for_timeout(1500)
    # duels sur une vraie liste
    lid = next(k for k, v in api("/api/etat")["profil"]["listes"].items() if v.get("nom") == "Lynch, du meilleur au pire")
    pp.goto(URL + f"/#/duels/{lid}")
    pp.reload()
    pp.wait_for_selector(".duel-film")
    pp.locator(".duel-film").first.click()
    pp.locator(".duel-film").first.click()            # double toucher : le duel suivant n'est pas joué
    for _ in range(5):
        pp.wait_for_timeout(350)
        pp.locator(".duel-film").first.click()
    pp.wait_for_timeout(350)
    avant = pp.inner_text("[data-duel]")
    pp.click("[data-passer]")
    pp.wait_for_timeout(350)
    capture(pp, "40_pc_duels")
    pp.click("[data-voir]")
    pp.click("[data-appliquer]")
    pp.wait_for_timeout(800)
    duels = api("/api/etat")["profil"]["duels"][lid]["c"]
    assert len(duels) == 6, duels
    assert api("/api/etat")["profil"]["listes"][lid]["classee"], "liste classée par les duels"
    # v54 : mode présentation d'une liste (compte à rebours), flèches et Échap
    pp.goto(URL + f"/#/liste/{lid}")
    pp.click("[data-presenter]")
    pp.click(".modale [data-sens='-1']")
    pp.wait_for_selector(".pz .pz-ouverture")
    pp.keyboard.press("ArrowRight")
    pp.wait_for_selector(".pz .pz-txt h2")
    pp.wait_for_timeout(600)
    capture(pp, "40c_pc_presentation")
    pp.keyboard.press("ArrowRight")
    assert pp.inner_text(".pz [data-pos]").startswith("2 /"), pp.inner_text(".pz [data-pos]")
    pp.keyboard.press("ArrowLeft")
    assert pp.inner_text(".pz [data-pos]").startswith("1 /")
    pp.keyboard.press("Escape")
    pp.wait_for_timeout(300)
    assert not pp.locator(".pz").count(), "présentation fermée par Échap"
    # tier list : toucher une affiche puis une ligne
    pp.goto(URL + f"/#/tiers/{lid}")
    pp.wait_for_selector(".tl-bac .tl-film")
    pp.locator(".tl-bac .tl-film").first.click()
    pp.click(".tl-ligne[data-l='0'] .tl-zone")
    pp.wait_for_selector(".tl-ligne[data-l='0'] .tl-film")
    pp.click("[data-tl-ajout]")
    pp.wait_for_timeout(900)
    pp.wait_for_timeout(1500)
    print("TIERS", api("/api/etat")["profil"]["profil"]["reglages"]["tiers"][lid])
    assert len(api("/api/etat")["profil"]["profil"]["reglages"]["tiers"][lid]["lignes"]) == 6
    assert len(api("/api/etat")["profil"]["profil"]["reglages"]["tiers"][lid]["lignes"][0]["items"]) == 1
    capture(pp, "40b_pc_tiers")
    # jeux : un film au hasard (tes films vus + les plus votés)
    pp.goto(URL + "/#/jeu")
    pp.wait_for_selector("[data-tirer]")
    pp.wait_for_function("!document.querySelector('[data-tirer]').disabled")
    pp.click("[data-tirer]")
    pp.wait_for_selector(".jeu-film h3")
    t1 = pp.inner_text(".jeu-film h3")
    pp.click("[data-encore]")
    pp.wait_for_timeout(200)
    capture(pp, "41_pc_jeu")
    for mode in ("millionnaire", "selection", "duel"):
        pp.click(f"[data-quiz={mode}]")
        pp.wait_for_selector(".qz .qz-q, .qz .vide", timeout=10000)
        capture(pp, f"41_pc_quiz_{mode}")
    pp.click("[data-quiz=millionnaire]")
    pp.wait_for_selector(".qz-opts button")
    pp.click("[data-j=moitie]")
    assert pp.locator(".qz-opts button.cache").count() == 2
    pp.locator(".qz-opts button:not(.cache)").first.click()
    pp.wait_for_selector(".qz-expl")
    pp.click("[data-s='moi']")
    assert "possible" in pp.inner_text("[data-total]") or "Chargement" in pp.inner_text("[data-total]")
    # accueil : synchro réduite, sorties de la semaine
    pp.goto(URL + "/#/")
    pp.wait_for_selector(".tdb")
    assert pp.locator(".tdb-ligne").count() <= 3
    capture(pp, "41_pc_accueil_v21", plein=True)
    # prix résumés, palmarès, statuette (Naomi Watts nommée pour Mulholland Drive)
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector(".ff-prix [data-palmares]")
    pp.wait_for_selector(".ff-cast .statuette-b")
    capture(pp, "42_pc_fiche_prix")
    pp.locator(".ff-prix [data-palmares]").first.click()
    pp.wait_for_selector(".modale .palm-c")
    assert "Pour ce film" in pp.inner_text(".modale"), "palmarès avec les personnes"
    capture(pp, "43_pc_palmares")
    pp.keyboard.press("Escape")
    # v50 : « Palmarès » à côté de « Synopsis », et « Je cherche des films dans ce genre »
    pp.wait_for_selector(".ff-boutons [data-palmares-b]:not([hidden])")
    pp.click(".ff-boutons [data-palmares-b]")
    pp.wait_for_selector(".modale .palm-c")
    pp.keyboard.press("Escape")
    pp.wait_for_function("!document.querySelector('#voile.ouvert')", timeout=5000)
    pp.click(".ff-boutons [data-envie]")
    pp.wait_for_timeout(900)
    env = ((api("/api/etat")["profil"]["profil"].get("reglages") or {}).get("envies") or [])
    assert env and env[0]["cle"] == "m:1018" and env[0]["g"], ("envie enregistrée avec ses genres", env)
    assert "actif" in (pp.get_attribute(".ff-boutons [data-envie]", "class") or ""), "bouton d'envie allumé"
    capture(pp, "43b_pc_fiche_boutons")
    # v50 : Découvrir › Palmarès : la cérémonie, puis la catégorie (Oscars › Meilleur acteur)
    pp.goto(URL + "/#/decouvrir/palmares")
    pp.wait_for_selector("[data-cer-b='oscars']")
    assert pp.locator(".palm-cats:visible").count() == 0, "catégories repliées au départ"
    pp.click("[data-cer-b='oscars']")
    pp.wait_for_selector("[data-pcode='oscar_acteur']:visible")
    capture(pp, "43c_pc_palmares_ceremonies")
    pp.click("[data-pcode='oscar_acteur']")
    pp.wait_for_selector("[data-g] .vignette")
    assert "Javier Bardem" in pp.inner_text("[data-g]"), "le lauréat sous le film"
    capture(pp, "43d_pc_palmares_acteur")
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector(".ff-affiche")
    # choisir une autre affiche
    pp.click(".ff-affiche")
    pp.wait_for_selector(".modale .choix-images, .modale .vide")
    pp.keyboard.press("Escape")
    # filmographie à finir
    api("/api/action", {"type": "objectif", "pid": 5602, "nom": "David Lynch", "role": "real", "annee": int(time.strftime("%Y")) + 1})
    pp.goto(URL + "/#/objectifs")
    pp.reload()
    pp.wait_for_selector(".obj .obj-chiffres")
    capture(pp, "44_pc_objectifs")
    # sauvegardes
    pp.goto(URL + "/#/reglages/historique")
    pp.wait_for_selector("[data-sauvegardes] [data-faire]")
    pp.click("[data-sauvegardes] [data-faire]")
    pp.wait_for_selector("[data-sauvegardes] [data-rest]")
    # réglages : tes cinémas
    pp.goto(URL + "/#/reglages/cinemas")
    pp.wait_for_selector("[data-cinemas] .hab")
    pp.fill("[data-p-nom]", "Zoé")
    pp.click("[data-p-ajout]")
    pp.wait_for_timeout(500)
    assert "Zoé" in (api("/api/etat")["profil"]["profil"]["reglages"].get("personnes") or []), "compagnon récurrent ajouté"
    capture(pp, "45_pc_reglages_cinemas", plein=True)
    assert "Pathé Valenciennes" in pp.inner_text("[data-cinemas]")
    assert set(api("/api/etat")["profil"]["profil"]["reglages"]["plateformes"]) >= {8, 11, 119, 381, 337, 234}, "plateformes ajoutées au profil"
    # v23 : listes par année filtrées (nombre et moyenne), étiquettes, erreurs en clair, stats du temps, récap en image
    pp.goto(URL + "/#/listes/auto/an:2026")
    pp.wait_for_selector("[data-resume] b")
    avant = pp.inner_text("[data-resume]")
    pp.click(".filtres-liste [data-fb=lieu]")
    pp.wait_for_timeout(200)
    assert "moyenne" in avant and pp.inner_text("[data-resume]") != avant, ("filtre « au cinéma » : nombre et moyenne recalculés", avant)
    capture(pp, "40_pc_liste_annee")
    pp.goto(URL + "/#/etiquette/lynch")
    pp.wait_for_selector(".grille .vignette")
    pp.goto(URL + "/#/erreurs")
    pp.wait_for_selector(".carte")
    capture(pp, "41_pc_erreurs")
    pp.goto(URL + "/#/stats?o=temps")
    voir_bloc(pp, "comparer")
    pp.wait_for_selector("[data-bloc=comparer] table")
    capture(pp, "42_pc_stats_temps", plein=True)
    pp.goto(URL + "/#/wrapped/2026-11?image=1")
    pp.wait_for_selector(".modale canvas")
    pp.wait_for_timeout(800)
    capture(pp, "43_pc_recap_image")
    with urllib.request.urlopen(URL + "/api/export/complet.zip", timeout=30) as r:
        assert r.read(2) == b"PK", "export complet : une archive ZIP"

    # ---- v29 : note prédite, nettoyage, listes intelligentes, égalités, affiches, Wrapped en stories
    for c, n in [("m:837", 6), ("m:11220", 8), ("m:638", 8.5), ("m:985", 7), ("m:793", 8), ("m:6977", 7.5), ("m:9426", 6.5), ("m:30018", 8)]:
        api("/api/action", {"type": "noter", "cle": c, "note": n})
    print("Notés :", sum(1 for t in api("/api/etat")["profil"]["titres"].values() if t.get("note") is not None and not t.get("x")),
          "— prédiction Premier Contact :", api("/api/prediction/m:329865"))
    api("/api/action", {"type": "suppr_titre", "cle": "m:11423"})      # tout est vu dans le faux univers : on en « dé-voit » un
    pas_vu = "m:11423"
    print("Pas vu :", pas_vu, api("/api/prediction/" + pas_vu))
    pp.goto(URL + "/#/titre/" + pas_vu)                                    # pas vu : note prédite + pourquoi
    pp.wait_for_selector("[data-prediction]:not([hidden]) .pr-note", timeout=15000)
    capture(pp, "50_pc_note_predite")
    pp.goto(URL + "/#/titre/m:1018")                                       # noté : « Silencio t'aurait prédit »
    pp.wait_for_selector(".ff-avant", timeout=15000)
    pp.goto(URL + "/#/personne/21684")                                     # durée sur les affiches + bouton watchlist
    pp.wait_for_selector(".pers-connu .grille .vignette")
    pp.wait_for_function("[...document.querySelectorAll('.grille .vignette[data-cle=\"m:11423\"] .v-meta')].some(e => /h/.test(e.textContent))", timeout=15000)
    pp.wait_for_selector(".grille .vignette[data-cle='m:11423'] .v-pred", timeout=15000)
    capture(pp, "50b_pc_personne_affiches")
    nv = pp.locator(".grille .vignette[data-cle='m:11423']").first
    cle_nv = "m:11423"
    nv.hover()
    nv.locator(".v-wl").click()
    pp.wait_for_selector(".modale [data-conseil]")
    assert "Regelegorilla" in pp.inner_text(".modale [data-conseil]") and "Mehdi Omais" in pp.inner_text(".modale [data-conseil]")
    pp.click(".modale [data-conseil] [data-g='Mehdi Omais']")
    pp.click(".modale .bouton.principal")
    pp.wait_for_timeout(600)
    assert "Mehdi Omais" in (api("/api/etat")["profil"]["watchlist"].get(cle_nv) or {}).get("conseils", []), "ajout watchlist depuis l'affiche"
    pp.goto(URL + "/#/decouvrir/predites")
    pp.wait_for_selector(".grille .vignette, .vide", timeout=20000)
    capture(pp, "51_pc_decouvrir_predites")
    pp.goto(URL + "/#/stats?o=chiffres")
    voir_bloc(pp, "prediction")
    pp.wait_for_selector("[data-bloc=prediction] .pf-chiffres", timeout=15000)
    voir_bloc(pp, "abonnement")
    pp.wait_for_selector("[data-bloc=abonnement] .vide")
    pp.locator("[data-bloc=prediction]").scroll_into_view_if_needed()
    capture(pp, "52_pc_fiabilite")
    # égalités : réglage de l'ordre
    pp.goto(URL + "/#/reglages/coherence")
    pp.wait_for_selector("[data-departage] .dep-l")
    pp.click("[data-departage] [data-bas='note']")
    pp.wait_for_timeout(500)
    assert api("/api/etat")["profil"]["profil"]["reglages"]["departage"][1] == "note", "ordre des égalités enregistré"
    # abonnement
    pp.goto(URL + "/#/reglages/cinemas")
    pp.fill("[data-abo=prix]", "21,90")
    pp.press("[data-abo=prix]", "Tab")
    pp.wait_for_timeout(400)
    pp.fill("[data-abo=place]", "13,50")
    pp.press("[data-abo=place]", "Tab")
    pp.wait_for_timeout(400)
    assert api("/api/etat")["profil"]["profil"]["reglages"]["abonnement_cine"]["prix"] == 21.9
    print("Cinémas :", api("/api/geo/cinemas"))
    pp.goto(URL + "/#/stats?o=cinemas")
    voir_bloc(pp, "abonnement")
    pp.wait_for_selector("[data-bloc=abonnement] .abo-mois")
    voir_bloc(pp, "carte_cines")
    pp.wait_for_selector("[data-bloc=carte_cines] .cc-liste")
    capture(pp, "53_pc_stats_cinemas", plein=True)
    # listes intelligentes : créer, puis noter un film → la liste se met à jour toute seule
    pp.goto(URL + "/#/listes")
    pp.click("[data-intelligente]")
    pp.wait_for_selector(".modale .regles-g")
    pp.fill(".modale [data-nom]", "Mes 9 et plus")
    pp.select_option(".modale [data-r=noteMin]", "9")
    pp.click(".modale [data-m=lieu] [data-v=cinema]")
    pp.click(".modale [data-m=lieu] [data-v=imax]")
    pp.wait_for_timeout(300)
    capture(pp, "54_pc_liste_intelligente")
    assert "au cinéma et en imax" in pp.inner_text(".modale [data-apercu]"), pp.inner_text(".modale [data-apercu]")
    pp.click(".modale [data-m=lieu] [data-v=cinema]")
    pp.click(".modale [data-m=lieu] [data-v=imax]")
    pp.click(".modale .bouton.principal")
    pp.wait_for_selector(".regles-resume")
    lid = next(k for k, l in api("/api/etat")["profil"]["listes"].items() if l.get("nom") == "Mes 9 et plus")
    avant = list(api("/api/etat")["profil"]["listes"][lid]["items"])
    api("/api/action", {"type": "noter", "cle": "m:290", "note": 10})
    pp.goto(URL + "/#/listes")
    pp.wait_for_timeout(500)
    pp.evaluate("Silencio.chargerEtat().then(() => Silencio.majListesAuto(10))")
    pp.wait_for_timeout(2500)
    apres = api("/api/etat")["profil"]["listes"][lid]["items"]
    assert "m:290" in apres and "m:290" not in avant, ("liste intelligente à jour toute seule", avant, apres)
    # nettoyage : un reste de test évident (vu dans le futur), supprimé partout
    api("/api/action", {"type": "journal", "entree": {"cle": "m:11104", "date": "2031-01-01", "note": 3, "critique": "test"}})
    pp.goto(URL + "/#/reglages/nettoyage")
    pp.wait_for_selector("[data-nettoyage] .net-l")
    capture(pp, "55_pc_nettoyage")
    assert "vu dans le futur" in pp.inner_text("[data-nettoyage]")
    pp.locator("[data-nettoyage] .net-l:has-text('vu dans le futur') input").first.check()
    pp.once("dialog", lambda d: d.accept())
    pp.click("[data-net-suppr]")
    pp.wait_for_selector(".modale .bouton.principal, .modale [data-ok]", timeout=5000)
    pp.locator(".modale button").filter(has_text="Supprimer").first.click()
    pp.wait_for_timeout(800)
    assert not any(e.get("date") == "2031-01-01" and not e.get("x") for e in api("/api/etat")["profil"]["journal"].values()), "reste de test supprimé"

    # ---- v31 : date inconnue et revisionnages numérotés, photos de profil, palmarès, filmo en longs métrages
    api("/api/action", {"type": "journal", "entree": {"cle": "m:1018", "date": "", "date_inconnue": True}})
    pp.evaluate("Silencio.chargerEtat()")
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector(".toi-vis")
    txt = pp.evaluate("[...document.querySelectorAll('.toi-vis')].map(e => e.textContent).join(' | ')")
    assert "Date inconnue" in txt and "1er visionnage" in txt and "e visionnage" in txt, ("visionnage à date inconnue numéroté", txt)
    pp.goto(URL + "/#/profil?o=journal")
    pp.wait_for_selector(".badge-revu", timeout=8000)
    capture(pp, "62_pc_journal_revus")
    api("/api/action", {"type": "profil", "champs": {"photos_lb": {"lily_lb": "https://a.ltrbxd.com/lily.jpg"}, "photo": "https://a.ltrbxd.com/moi.jpg"}})
    pp.evaluate("Silencio.chargerEtat()")
    pp.goto(URL + "/#/")
    pp.wait_for_timeout(800)
    assert pp.evaluate("Silencio.photoDe(null, 'lily_lb')") == "https://a.ltrbxd.com/lily.jpg", "photo d'un compte Letterboxd suivi, synchronisée dans le profil"
    pp.goto(URL + "/#/personne/5602")
    pp.wait_for_selector("[data-fmt-f] button.actif[data-v='long']")
    pp.select_option("[data-tri-filmo]", "pred")
    pp.wait_for_timeout(800)
    pp.goto(URL + "/#/decouvrir/predites")
    pp.wait_for_selector("[data-fmt] button.actif[data-v='long'], .vide", timeout=20000)
    capture(pp, "63_pc_predites_formats")
    pp.goto(URL + "/#/titre/m:11423")
    pp.wait_for_selector("[data-prediction]:not([hidden]) .pr-note", timeout=15000)
    pp.locator("[data-prediction]").scroll_into_view_if_needed()
    capture(pp, "64_pc_pourquoi")
    # v33 : détail du calcul d'une ligne, même note sur la fiche, les affiches et Découvrir
    if pp.locator(".pr-l > summary").count():
        pp.locator(".pr-l > summary").first.click()
        pp.wait_for_selector(".pr-l[open] .pr-calc", timeout=5000)
        capture(pp, "65_pc_detail_calcul")
    pf = api("/api/prediction/m:11423")
    pc = api("/api/complements?c=m:11423")
    assert pc["r"]["m:11423"].get("pred") == pf["pred"], ("fiche et affiches : même note prédite", pc, pf["pred"])
    assert abs(pf["total"] - pf["base"] - sum(x["c"] for x in pf["pourquoi"])) < 0.02, "fiche : la somme affichée tombe juste"
    txt = pp.inner_text("[data-prediction] .pr-note").strip()
    assert txt == str(pf["pred"]).replace(".", ",").replace(",0", ""), ("note de la fiche", txt, pf["pred"])
    print("Prédiction v6 :", {k: pf[k] for k in ("pred", "base", "imdb", "lb", "tmdb", "coeur")}, [(x["famille"], x["c"]) for x in pf["pourquoi"][:6]])
    # v35 : Découvrir en liste sans fin, ajout à la watchlist sans bouger la page, retour au même endroit, recherche partout
    for _ in range(30):
        d1 = api("/api/predictions?type=m&formats=tout&liste=top&debut=0&nb=3")
        if d1.get("total"):
            break
        time.sleep(1)
    for _ in range(90):                                  # machine lente : on laisse au calcul en fond le temps de démarrer
        _pg = api("/api/predictions?type=m&formats=tout&liste=top&debut=0&nb=1").get("progression") or {}
        if _pg.get("calcules", 0) > 0:
            break
        time.sleep(1)
    assert _pg.get("candidats", 0) > 0 and _pg.get("calcules", 0) > 0, ("le calcul en fond trouve et calcule des titres", _pg)
    print("Découvrir :", {k: d1.get(k) for k in ("total", "attente", "suite", "progression")}, [x["cle"] for x in d1.get("r", [])])
    d2 = api("/api/predictions?type=m&formats=tout&liste=top&debut=3&nb=3")
    assert "suite" in d1 and "total" in d1 and not ({x["cle"] for x in d1["r"]} & {x["cle"] for x in d2["r"]}), ("pages de Découvrir", d1.get("total"), d1.get("suite"))
    pp.set_viewport_size({"width": 1280, "height": 500})
    pp.goto(URL + "/#/decouvrir/predites")
    pp.wait_for_selector("[data-grille], .vide", timeout=20000)
    capture(pp, "65b_pc_decouvrir_listes")
    pp.goto(URL + "/#/personne/21684")
    pp.wait_for_selector(".grille .vignette[data-cle='m:11423'] .v-wl", timeout=20000, state="attached")
    btn = pp.locator(".grille .vignette[data-cle='m:11423'] .v-wl").first
    btn.scroll_into_view_if_needed()
    pp.mouse.wheel(0, 60)
    pp.wait_for_timeout(400)
    y_avant = pp.evaluate("scrollY")
    cle_wl = btn.evaluate("b => b.dataset.wlRapide")
    btn.click(force=True)
    pp.wait_for_selector(".modale .bouton.principal")
    pp.click(".modale .bouton.principal")
    pp.wait_for_selector(f".vignette[data-cle='{cle_wl}'] .v-wl.dedans", timeout=5000, state="attached")
    pp.wait_for_timeout(2600)
    y_apres = pp.evaluate("scrollY")
    assert y_avant > 50 and abs(y_apres - y_avant) < 30, ("ajout à la watchlist depuis une page d'affiches : la page ne bouge pas", y_avant, y_apres)
    capture(pp, "66_pc_decouvrir_sans_saut")
    # retour arrière : même position
    pp.evaluate(f"location.hash = '#/titre/{cle_wl}'")
    pp.wait_for_selector("#vue .fond-film, #vue .titre-page", timeout=10000, state="attached")
    pp.wait_for_timeout(800)
    assert pp.evaluate("scrollY") < 5, ("une nouvelle page s'ouvre en haut", pp.evaluate("scrollY"))
    pp.go_back()
    pp.wait_for_selector(f".vignette[data-cle='{cle_wl}']", timeout=10000, state="attached")
    pp.wait_for_timeout(1200)
    y_retour = pp.evaluate("scrollY")
    assert abs(y_retour - y_apres) < 60, ("retour : même position", y_apres, y_retour)
    pp.set_viewport_size({"width": 1280, "height": 800})
    # v38 : réglages d'importance, réalisateurs à découvrir, alertes, au cinéma
    assert "r" in api("/api/realisateurs-a-decouvrir") and "r" in api("/api/alertes-pred") and "r" in api("/api/predictions?type=m&liste=cinema&formats=tout")
    pp.goto(URL + "/#/reglages/coherence")
    pp.wait_for_selector("[data-importance='image']", timeout=10000)
    # v50 : priorités des notes prédites, et l'envie ajoutée depuis la fiche
    pp.check("[data-prio='classiques']")
    pp.wait_for_timeout(900)
    pp.fill("[data-prio-q]", "scien")
    pp.wait_for_selector("[data-prio-ajoute='g:878']")
    pp.click("[data-prio-ajoute='g:878']")
    pp.wait_for_timeout(900)
    pr = (api("/api/etat")["profil"]["profil"].get("reglages") or {}).get("priorites_pred") or {}
    assert pr.get("classiques") and "g:878" in pr.get("themes", []), ("priorités enregistrées", pr)
    assert pp.locator("[data-envie-retire='m:1018']").count() == 1, "envie listée dans les réglages"
    pp.locator("[data-priorites]").scroll_into_view_if_needed()
    capture(pp, "55b_pc_priorites")
    pp.click("[data-envie-retire='m:1018']")
    pp.wait_for_timeout(900)
    assert not ((api("/api/etat")["profil"]["profil"].get("reglages") or {}).get("envies") or []), "envie retirée"
    d = api("/api/prediction/m:329865")
    assert d.get("peu") is not None or any(x["famille"] == "priorites" for x in d.get("pourquoi", [])) or d.get("indispo"), ("priorités dans le détail", d.get("pourquoi"))
    assert pp.locator("#vue input[data-importance]").count() == 8, ("8 réglages d'importance", pp.locator("input[data-importance]").count())
    pp.locator("#vue [data-importance='image']").fill("8")
    pp.locator("#vue [data-importance='image']").dispatch_event("change")
    pp.wait_for_timeout(1200)
    assert ((api("/api/etat")["profil"].get("profil") or {}).get("reglages") or {}).get("importance_pred", {}).get("image") == 8, "importance enregistrée"
    capture(pp, "68_pc_reglages_importance")
    # recherche partout : touche « / » et geste vers le haut tout en haut de page
    pp.goto(URL + "/#/stats")
    pp.wait_for_timeout(500)
    pp.keyboard.press("/")
    pp.wait_for_selector(".rech-rapide.ouverte input", timeout=3000)
    capture(pp, "67_pc_recherche_partout")
    pp.keyboard.type("Zodiac")
    pp.keyboard.press("Enter")
    pp.wait_for_function("location.hash.startsWith('#/recherche')", timeout=5000)
    pp.goto(URL + "/#/profil")
    pp.wait_for_timeout(500)
    pp.evaluate("scrollTo(0,0)")
    for _ in range(4):
        pp.mouse.wheel(0, -100)
        pp.wait_for_timeout(60)
    pp.wait_for_selector(".rech-rapide.ouverte", timeout=3000)
    pp.keyboard.press("Escape")
    # ---- v39 : Weather Advice (publication de la liste de conseils), moins de texte, « + », sélection groupée, trophées
    etat = api("/api/etat")["profil"]
    lid = next(k for k, l in etat["listes"].items() if not l.get("x") and l.get("nom", "").startswith("Lynch"))
    api("/api/action", {"type": "profil", "champs": {"reglages": {"weather_liste": lid, "weather_depot": "test/weather-advice"}}})
    rw = api("/api/weather/publier", {})
    assert rw.get("ok") and rw.get("films") == 4, ("Weather Advice publié", rw)
    wd = json.loads(faux_services.WEATHER["data/silencio.json"][1])
    assert len(wd["films"]) == 4 and wd["films"][0]["cle"] == etat["listes"][lid]["items"][0] and wd["films"][0].get("n") is not None, ("export : films de la liste, avec ma note", wd["films"][:1])
    assert "data/catalogue.json" in faux_services.WEATHER and "data/edits.json" in faux_services.WEATHER, "catalogue et edits.json créés"
    tout = b"".join(v[1] for v in faux_services.WEATHER.values())
    assert b"jeton-etienne" not in tout and b"Bearer" not in tout, "aucun jeton dans les fichiers publiés"
    faux_services.WEATHER["data/edits.json"] = ("e1", json.dumps({"films": {}, "personnes": {"marie": {"nom": "Marie", "films": ["m:11220"]}}}).encode())
    rw = api("/api/weather/publier", {})
    wd = json.loads(faux_services.WEATHER["data/silencio.json"][1])
    assert any(f["cle"] == "m:11220" and f.get("hors") for f in wd["films"]), "un film choisi pour une personne est exporté (hors liste)"
    assert api("/api/weather")["films"] == 5, "état de la publication"
    # ---- v43 : canal publié, coches des amis relevées (notification), suivi, « Recommander à… »
    assert wd.get("canal", "").startswith("wa-"), "canal ntfy publié"
    _t = time.time()
    faux_services.NTFY.extend([
        {"id": "n1", "time": _t, "event": "message", "message": json.dumps({"v": 1, "p": "marie", "e": "etat", "i": 0, "nb": 1, "vus": "m:1018=9,m:11220=0", "env": "m:550"})},
        {"id": "n2", "time": _t, "event": "message", "message": json.dumps({"v": 1, "p": "marie", "e": "vu", "c": "m:11220", "n": 7, "a": "Pas mal"})},
        {"id": "n3", "time": _t, "event": "message", "message": json.dumps({"v": 1, "p": "inconnu", "e": "vu", "c": "m:550", "n": 2})},
    ])
    sv = api("/api/weather/suivi")
    ma = next(x for x in sv["personnes"] if x["slug"] == "marie")
    assert ma["vus"] == {"m:1018": 9.0, "m:11220": 7.0} and ma["recos_vues"] == 1 and ma["envies"] == ["m:550"] and ma["avis"]["m:11220"] == "Pas mal", ma
    nts = [n for n in api("/api/notifs")["r"] if n.get("titre", "").startswith("Marie a vu")]
    assert len(nts) == 1 and "★★★½" in nts[0]["texte"] and "Pas mal" in nts[0]["texte"], ("notification « Marie a vu… »", nts)
    sv = api("/api/weather/suivi")
    assert len([n for n in api("/api/notifs")["r"] if n.get("titre", "").startswith("Marie a vu")]) == 1, "pas de notification en double"
    rr = api("/api/weather/recommander", {"cle": "m:1018", "slug": "marie", "oui": True, "special": True, "mot": "Pour toi !"})
    assert rr.get("ok"), rr
    ew = json.loads(faux_services.WEATHER["data/edits.json"][1])
    assert "m:1018" in ew["personnes"]["marie"]["spe"] and ew["films"]["m:1018"]["mots"]["marie"] == "Pour toi !", ew
    pf = api("/api/weather/pour?cle=m:1018")["personnes"]
    assert pf and pf[0]["spe"] and pf[0]["mot"] == "Pour toi !", pf
    pp.goto(URL + "/#/weather"); pp.reload()
    pp.wait_for_selector("a.ligne[href='#/weather/marie']", timeout=6000)
    pp.locator("a.ligne[href='#/weather/marie']").click()
    pp.wait_for_selector("[data-wa] .grille", timeout=6000)
    capture(pp, "72_pc_weather_suivi")
    assert pp.locator("[data-menu-wa]:not(.cache)").count() == 1, "menu Weather Advice visible"
    pp.goto(URL + "/#/liste/" + lid)
    pp.reload()
    pp.wait_for_selector("[data-items] .vignette, [data-items] .ligne", timeout=8000)
    pp.locator(".liens-tete button[data-editer]").first.click()
    pp.wait_for_selector("[data-weather]:checked", state="attached", timeout=4000)
    capture(pp, "69_pc_liste_weather")
    pp.keyboard.press("Escape")
    pp.wait_for_timeout(400)
    pp.goto(URL + "/#/listes")
    pp.wait_for_selector(".bt-plus[data-nouvelle]", timeout=5000)
    pp.goto(URL + "/#/profil")
    pp.wait_for_selector(".onglets a[href='#/listes']", timeout=5000)
    assert pp.locator(".onglets a[href='#/journal']").count() == 1, "profil : Journal ouvre la même page que le menu"
    assert "tr-palme" in pp.evaluate("Silencio.ICONE_STATUETTE('gagne', \"Palme d'or\")") and "tr-ours" in pp.evaluate("Silencio.ICONE_STATUETTE('nomme', 'Ours d’or')"), "trophées par cérémonie"
    assert pp.evaluate("[9.4, 9.1, 8.7, 8.4, 0.8, 1.2, 4.26].map(Silencio.noteCoherente).join()") == "10,9.5,9,8.5,0.5,1,4.5", "cohérence aux extrêmes"
    pp.goto(URL + "/#/titre/m:1018")
    pp.wait_for_selector(".ff-note", timeout=8000)
    pp.wait_for_timeout(2500)
    txt = pp.locator(".ff-note").inner_text()
    assert "aurait prédit" not in txt and "tu as aimé" not in txt, ("moins de texte sur la fiche", txt)
    if pp.locator(".ff-rang").count():
        assert " sur " not in pp.locator(".ff-rang").inner_text(), pp.locator(".ff-rang").inner_text()
    if pp.locator(".ff-avant").count():
        assert pp.locator(".pr-replie").count() == 1, "détail de la prédiction sur un film vu"
    capture(pp, "70_pc_fiche_vue_v39", plein=True)
    # sélection groupée : + Liste → nouvelle liste avec la sélection
    pp.goto(URL + "/#/liste/" + lid)
    pp.wait_for_selector("[data-selection]", timeout=5000)
    pp.locator("[data-selection]").first.click()
    vs = pp.locator("[data-items] [data-cle]")
    vs.nth(0).click()
    vs.nth(1).click()
    pp.evaluate("window.prompt = () => 'Sélection v39'")
    pp.locator(".barre-selection [data-a='liste']").click()
    pp.wait_for_selector("[data-nouv]", timeout=3000)
    pp.locator("[data-nouv]").click()
    pp.wait_for_function("location.hash.startsWith('#/liste/') && !location.hash.includes('" + lid + "')", timeout=6000)
    nl = [l for l in api("/api/etat")["profil"]["listes"].values() if l.get("nom") == "Sélection v39"]
    assert nl and len(nl[0]["items"]) == 2, ("nouvelle liste créée avec la sélection", nl)
    # ---- v45 : amis Silencio (invitation, QR, demandes), note commune, code de secours
    inv = api("/api/invitation")
    assert inv.get("qr", "").startswith("silencio://invitation?") and "invitation.html#" in inv.get("lien", ""), inv
    li = api("/api/invitation/lire", {"code": inv["qr"]})
    assert li.get("pid") == api("/api/etat")["appareil"]["profil"] and li.get("meme_depot"), li
    ce = {x["pid"]: x["statut"] for x in api("/api/etat")["cercle"]}
    assert ce.get("lily") == "ami", ("Lily (ancien profil) reste amie", ce)
    api("/api/amis/demande", {"pid": "lily"})
    assert api("/api/etat")["profil"]["profil"]["amis"] == ["lily"] and "lily" in api("/api/etat")["amis"], "liste d'amis explicite"
    pc = api("/api/pred-commune?cles=m:1018,m:550&qui=moi,lily")["r"]
    assert "m:1018" in pc and "moi" in pc["m:1018"]["notes"], pc
    # v49 : état allégé (amis renvoyés seulement s'ils ont changé, photos servies à part, réponses compressées)
    e1 = api("/api/etat")
    assert e1.get("amis_sig") and "lily" in e1["amis"], "signature des amis"
    ph = e1["amis"]["lily"]["profil"].get("photo_perso", "")
    assert ph.startswith("/api/photo/lily"), ("photo d'ami servie par URL, pas en data:", ph[:40])
    e2 = api("/api/etat?amis_sig=" + e1["amis_sig"])
    assert e2.get("amis_inchanges") and "amis" not in e2, "amis inchangés : pas renvoyés"
    with urllib.request.urlopen(URL + ph, timeout=10) as r:
        assert r.headers.get("Content-Type", "").startswith("image/") and len(r.read()) > 100, "photo d'ami lisible"
    with urllib.request.urlopen(urllib.request.Request(URL + "/app.js", headers={"Accept-Encoding": "gzip"}), timeout=30) as r:
        assert r.headers.get("Content-Encoding") == "gzip", "grosse réponse compressée"
    pp.goto(URL + "/#/amis"); pp.reload()
    pp.wait_for_selector("[data-inviter]", timeout=6000)
    pp.locator("[data-inviter]").click()
    pp.wait_for_selector(".qr-boite svg", timeout=6000)
    capture(pp, "73_pc_inviter")
    pp.keyboard.press("Escape")
    pp.goto(URL + "/#/invitation?d=" + inv["code"])
    pp.wait_for_selector("[data-ok]", timeout=6000)
    errs = []; pp.on("pageerror", lambda e: errs.append(str(e)))
    pp.goto(URL + "/#/titre/m:1018"); pp.reload()
    try:
        pp.wait_for_selector("[data-pred-commune] [data-qui]", timeout=10000)
    except Exception:
        print("ERREURS JS :", errs, pp.evaluate("[!!document.querySelector('[data-pred-commune]'), Object.keys(Silencio.amis||{}), typeof Silencio.predCommune]")); capture(pp, "74_debug"); raise
    pp.locator("[data-pred-commune] [data-qui]").first.click()
    pp.wait_for_selector("[data-pred-commune] .pc-notes", timeout=10000)
    capture(pp, "74_pc_avec_qui")
    pc = api("/api/pred-commune?cles=m:1018&qui=moi,lily")["r"]["m:1018"]
    assert "lily" in pc["notes"] and pc["commune"] is not None, ("note prédite de Lily (peu de notes)", pc)
    tp = json.dumps({"nom": "Lily", "parties": 7, "victoires": 3, "record": 8450, "jeu": "Le grand écart",
                     "succes": [{"id": "cafe", "nom": "Damn fine coffee", "desc": "Gagner sa première partie"}],
                     "derniere_partie": {"rang": 1, "joueurs": 3}}).encode()
    faux_services.DEPOT["fichiers"][("profils", "profils/lily.twinpicks.json")] = ("tp1", tp)
    assert api("/api/synchroniser", {})["ok"]
    for _ in range(20):
        if (api("/api/twinpicks?pid=lily").get("p") or {}).get("parties") == 7:
            break
        time.sleep(0.5)
    assert api("/api/twinpicks?pid=lily")["p"]["victoires"] == 3, "palmarès Twin Picks lu dans le cercle"
    pp.goto(URL + "/#/profil/lily?o=cote")
    pp.wait_for_selector(".cote-table", timeout=8000)
    pp.wait_for_selector(".tp-bloc", timeout=8000)
    capture(pp, "75_pc_cote_a_cote")
    pp.goto(URL + "/#/decouvrir/soir")
    pp.wait_for_selector("[data-soir-tri]", timeout=8000)
    pp.wait_for_timeout(1500)
    capture(pp, "76_pc_ce_soir_commune")
    cs = api("/api/compte/code_secours", {"mot_de_passe": "silencio-test-1"})
    assert cs.get("ok") and len(cs["secours"]) == 19, cs
    moi = api("/api/etat")["appareil"]["profil"]
    assert api("/api/synchroniser", {})["ok"]
    rs = api("/api/compte/secours", {"identifiant": moi, "code": cs["secours"].lower(), "nouveau": "nouveau-mdp-2026"})
    assert rs.get("ok") and rs.get("secours") != cs["secours"], rs
    assert api("/api/etat")["compte"]["connecte"] and api("/api/etat")["appareil"]["profil"] == moi == "etienne", "reconnecté avec le nouveau mot de passe"
    assert "lily" in api("/api/etat")["amis"], "les amis survivent au code de secours"
    # ---- v46 : propositions sous la recherche rapide, notes prédites d'une personne (Weather Advice), notifications
    pp.goto(URL + "/#/"); pp.wait_for_timeout(800)
    mot = pp.evaluate("(Silencio.info('m:1018')?.t || 'Mulholland').split(' ')[0]")
    pp.evaluate("Silencio.ouvrirRecherche()"); pp.wait_for_timeout(300)
    pp.fill(".rech-rapide input", mot)
    try:
        pp.wait_for_selector(".rr-sugg .ligne", timeout=8000)
    except Exception:
        print("RECHERCHE", mot, pp.evaluate("[document.activeElement?.outerHTML?.slice(0,80), Silencio.rechercheLocale(" + repr(mot) + ").length]")); capture(pp, "77_debug"); raise
    capture(pp, "77_pc_recherche_propositions")
    pp.keyboard.press("Escape")
    wp = api("/api/weather/predictions?slug=marie")
    assert "r" in wp and wp.get("notes", 0) >= 1, wp
    pp.goto(URL + "/#/weather/marie")
    pp.wait_for_selector("[data-wa-pred] .ligne, [data-wa-pred] .vide", timeout=10000)
    capture(pp, "78_pc_wa_personne")
    types = {n.get("type") for n in api("/api/notifs")["r"] if not n.get("lu")}
    assert types <= {"ami", "dispo", "sortie"}, ("seulement les notifications essentielles", types)
    print("Bilan :", {k: v for k, v in api("/api/prediction-bilan").items() if k in ("mae", "mae_base", "ia", "par_mois", "duree")})
    nav.close()

    # ---- téléphone : profil et stats, à la recherche de textes qui se chevauchent
    CHEV = """() => { const els = [...document.querySelectorAll('#vue *')].filter(e => { if (!e.offsetParent) return false;
        const st = getComputedStyle(e); if (st.visibility === 'hidden' || +st.opacity === 0) return false;
        return [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()); });
      const R = els.map(e => e.getBoundingClientRect()); const res = [];
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
        if (els[i].contains(els[j]) || els[j].contains(els[i])) continue;
        const a = R[i], b = R[j]; const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 4 && y > 4 && a.width && b.width) res.push((els[i].className || els[i].tagName) + ' / ' + (els[j].className || els[j].tagName) + ' : ' + els[i].textContent.trim().slice(0, 20) + ' | ' + els[j].textContent.trim().slice(0, 20));
      } return res.slice(0, 12); }"""
    nav2 = p.chromium.launch()
    tel2 = nav2.new_context(**TEL)
    tel2.route("https://tile.openstreetmap.org/**", lambda r: r.fulfill(status=200, content_type="image/png", body=ICONE))
    pt = tel2.new_page()
    pt.on("pageerror", lambda e: erreurs.append(str(e)))
    chevauchements = {}
    for nom, h in [("profil", "#/profil"), ("profil_wrapped", "#/profil?o=wrapped"), ("profil_personnes", "#/profil?o=personnes"), ("profil_films", "#/profil?o=films"),
                   ("stats_chiffres", "#/stats?o=chiffres"), ("stats_personnes", "#/stats?o=personnes"), ("stats_gouts", "#/stats?o=gouts"), ("stats_criteres", "#/stats?o=criteres"),
                   ("stats_cinemas", "#/stats?o=cinemas"), ("stats_temps", "#/stats?o=temps"), ("stats_amis", "#/stats?o=amis")]:
        pt.goto(URL + "/" + h)
        pt.wait_for_timeout(2500)
        capture(pt, "60_tel_" + nom, plein=True)
        c = pt.evaluate(CHEV)
        d = pt.evaluate(DEBORDE)
        if c or d:
            chevauchements[nom] = (c, d)
    pt.goto(URL + "/#/wrapped/2026-11")
    pt.wait_for_selector(".w-carte")
    pt.wait_for_timeout(1500)
    capture(pt, "61_tel_wrapped_1")
    pt.mouse.click(382, 110)                                    # bord droit : carte suivante (format stories)
    pt.wait_for_timeout(1200)
    capture(pt, "61_tel_wrapped_2")
    for k in range(3, 9):
        pt.mouse.click(382, 110)
        pt.wait_for_timeout(900)
        capture(pt, f"61_tel_wrapped_{k}")
    assert pt.evaluate("location.hash").startswith("#/wrapped"), "toucher le bord droit fait défiler le Wrapped"
    # v49 : pages principales au téléphone, photos des amis comprises
    for nom, h in [("accueil", "#/"), ("amis", "#/amis"), ("profil_lily", "#/profil/lily"), ("fiche", "#/titre/m:1018"),
                   ("stats_annees", "#/stats?o=annees"), ("predites", "#/decouvrir/predites"), ("listes", "#/listes"), ("journal", "#/journal")]:
        pt.goto(URL + "/" + h)
        pt.wait_for_timeout(2500)
        capture(pt, "62_tel_" + nom, plein=True)
        c = pt.evaluate(CHEV)
        d = pt.evaluate(DEBORDE)
        if c or d:
            chevauchements[nom] = (c, d)
        cassees = pt.evaluate("[...document.images].filter(i => i.complete && i.src.includes('/api/photo/') && !i.naturalWidth).map(i => i.src)")
        assert not cassees, ("photo d'ami cassée", nom, cassees)
    pt.goto(URL + "/#/amis"); pt.wait_for_timeout(2000)
    assert pt.evaluate("[...document.images].some(i => i.src.includes('/api/photo/lily') && i.naturalWidth > 0)"), "photo de Lily affichée (page Amis, téléphone)"
    print("Chevauchements (téléphone) :", json.dumps(chevauchements, ensure_ascii=False, indent=1) if chevauchements else "aucun")
    nav2.close()

serveur.terminate()
sortie = serveur.communicate(timeout=10)[0].decode(errors="replace")
tracebacks = [l for l in sortie.splitlines() if "Traceback" in l or "Error" in l]
print("Erreurs navigateur :", erreurs or "aucune")
print("Erreurs serveur :", "\n".join(sortie.splitlines()[-30:]) if tracebacks else "aucune")
shutil.rmtree(DONNEES, ignore_errors=True)
if erreurs or tracebacks:
    sys.exit(1)
print("Parcours complet OK")
