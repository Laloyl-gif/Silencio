"""Silencio : réglages fixes et emplacements des fichiers.

Tout ce qui t'appartient (profil, caches, réglages de cet appareil) est dans donnees/ : une mise à jour du code ne
l'efface jamais. Sur Android, l'application donne ce dossier par la variable SILENCIO_DONNEES.
"""
import os

def version_disque():
    """La version du code sur le disque (elle change quand on publie pendant que Silencio tourne)."""
    try:
        return open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "VERSION"), encoding="utf-8").read().strip()
    except OSError:
        return VERSION


VERSION = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "VERSION"), encoding="utf-8").read().strip()
RACINE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(RACINE, "web")
DONNEES = os.environ.get("SILENCIO_DONNEES") or os.path.join(RACINE, "donnees")
CACHE = os.path.join(DONNEES, "cache")
PORT = int(os.environ.get("SILENCIO_PORT") or 8642)

# Clé TMDB (la même que Twin Picks) ; on peut mettre la sienne dans Réglages.
CLE_TMDB = "86ed8f1a7ba89d86b9736b6f0b765375"
# Adresses des services (remplaçables pour les tests hors ligne).
API_TMDB = os.environ.get("SILENCIO_TMDB") or "https://api.themoviedb.org/3"
IMG_TMDB = os.environ.get("SILENCIO_TMDB_IMG") or "https://image.tmdb.org/t/p/"
SITE_TMDB = "https://www.themoviedb.org"
API_GITHUB = os.environ.get("SILENCIO_GITHUB") or "https://api.github.com"
WIKIDATA = os.environ.get("SILENCIO_WIKIDATA") or "https://query.wikidata.org/sparql"
IMDB_NOTES = os.environ.get("SILENCIO_IMDB") or "https://datasets.imdbws.com/title.ratings.tsv.gz"
IMDB_VOTES_MIN = 30                    # on garde les notes IMDb des titres d'au moins 30 votes
API_REFRACT = os.environ.get("SILENCIO_REFRACT") or "https://getrefract.app/v1"
NOMINATIM = os.environ.get("SILENCIO_NOMINATIM") or "https://nominatim.openstreetmap.org/search"
NTFY = os.environ.get("SILENCIO_NTFY") or "https://ntfy.sh"
REGION = "FR"                           # « où le regarder » et dates de sortie
LANGUE = "fr-FR"

# Métiers retenus pour les stats (TMDB « job ») : clé courte -> libellé
METIERS = {
    "Director": "real", "Screenplay": "scen", "Writer": "scen", "Story": "scen", "Novel": "scen",
    "Director of Photography": "image", "Original Music Composer": "musique", "Music": "musique",
    "Editor": "montage", "Production Design": "decors", "Costume Design": "costumes", "Producer": "prod",
    "Casting": "casting", "Sound Designer": "son", "Visual Effects Supervisor": "vfx",
}
NB_ACTEURS = 15                         # acteurs gardés par film pour les stats

# Prix suivis (Wikidata, par leur nom anglais) : clé -> (libellé, nom Wikidata)
PRIX = {
    "palme": ("Palme d'or", "Palme d'Or"),
    "oscar": ("Oscar du meilleur film", "Academy Award for Best Picture"),
    "lion": ("Lion d'or", "Golden Lion"),
    "ours": ("Ours d'or", "Golden Bear"),
    "cesar": ("César du meilleur film", "César Award for Best Film"),
    "bafta": ("BAFTA du meilleur film", "BAFTA Award for Best Film"),
    "oscar_inter": ("Oscar du film international", "Academy Award for Best International Feature Film"),
}

# v50 : Découvrir › Palmarès, cérémonie puis catégorie. (code, libellé court, noms Wikidata en anglais). Les prix d'une
# personne (meilleur acteur…) sont rattachés au film par « pour l'œuvre » (P1686) : la liste donne le film et le lauréat.
CEREMONIES = [
    ("oscars", "Oscars", [
        ("oscar", "Meilleur film", ["Academy Award for Best Picture"]),
        ("oscar_real", "Meilleure réalisation", ["Academy Award for Best Director"]),
        ("oscar_acteur", "Meilleur acteur", ["Academy Award for Best Actor"]),
        ("oscar_actrice", "Meilleure actrice", ["Academy Award for Best Actress"]),
        ("oscar_acteur2", "Meilleur second rôle masculin", ["Academy Award for Best Supporting Actor"]),
        ("oscar_actrice2", "Meilleur second rôle féminin", ["Academy Award for Best Supporting Actress"]),
        ("oscar_scen", "Meilleur scénario original", ["Academy Award for Best Original Screenplay", "Academy Award for Best Writing (Original Screenplay)"]),
        ("oscar_adapt", "Meilleur scénario adapté", ["Academy Award for Best Adapted Screenplay", "Academy Award for Best Writing (Adapted Screenplay)"]),
        ("oscar_image", "Meilleure photographie", ["Academy Award for Best Cinematography"]),
        ("oscar_musique", "Meilleure musique", ["Academy Award for Best Original Score"]),
        ("oscar_montage", "Meilleur montage", ["Academy Award for Best Film Editing"]),
        ("oscar_inter", "Film international", ["Academy Award for Best International Feature Film"]),
        ("oscar_anim", "Film d'animation", ["Academy Award for Best Animated Feature"]),
        ("oscar_doc", "Documentaire", ["Academy Award for Best Documentary Feature Film", "Academy Award for Best Documentary Feature"]),
    ]),
    ("cannes", "Cannes", [
        ("palme", "Palme d'or", ["Palme d'Or"]),
        ("cannes_gp", "Grand prix", ["Grand Prix (Cannes Film Festival)"]),
        ("cannes_real", "Prix de la mise en scène", ["Best Director Award (Cannes Film Festival)"]),
        ("cannes_jury", "Prix du jury", ["Jury Prize (Cannes Film Festival)"]),
        ("cannes_acteur", "Interprétation masculine", ["Best Actor Award (Cannes Film Festival)"]),
        ("cannes_actrice", "Interprétation féminine", ["Best Actress Award (Cannes Film Festival)"]),
        ("cannes_scen", "Prix du scénario", ["Best Screenplay Award (Cannes Film Festival)"]),
        ("camera", "Caméra d'or", ["Caméra d'Or", "Camera d'Or"]),
    ]),
    ("cesar", "César", [
        ("cesar", "Meilleur film", ["César Award for Best Film"]),
        ("cesar_real", "Meilleure réalisation", ["César Award for Best Director"]),
        ("cesar_acteur", "Meilleur acteur", ["César Award for Best Actor"]),
        ("cesar_actrice", "Meilleure actrice", ["César Award for Best Actress"]),
        ("cesar_scen", "Meilleur scénario original", ["César Award for Best Original Screenplay"]),
        ("cesar_premier", "Meilleur premier film", ["César Award for Best First Feature Film"]),
        ("cesar_etranger", "Meilleur film étranger", ["César Award for Best Foreign Film"]),
    ]),
    ("venise", "Venise", [
        ("lion", "Lion d'or", ["Golden Lion"]),
        ("venise_gp", "Grand prix du jury", ["Grand Jury Prize (Venice Film Festival)"]),
        ("venise_real", "Lion d'argent (mise en scène)", ["Silver Lion", "Silver Lion for Best Director"]),
        ("venise_acteur", "Coupe Volpi, acteur", ["Volpi Cup for Best Actor"]),
        ("venise_actrice", "Coupe Volpi, actrice", ["Volpi Cup for Best Actress"]),
    ]),
    ("berlin", "Berlin", [
        ("ours", "Ours d'or", ["Golden Bear"]),
        ("berlin_gp", "Grand prix du jury", ["Silver Bear Grand Jury Prize"]),
        ("berlin_real", "Ours d'argent (mise en scène)", ["Silver Bear for Best Director"]),
    ]),
    ("bafta", "BAFTA", [
        ("bafta", "Meilleur film", ["BAFTA Award for Best Film"]),
        ("bafta_real", "Meilleure réalisation", ["BAFTA Award for Best Direction"]),
        ("bafta_acteur", "Meilleur acteur", ["BAFTA Award for Best Actor in a Leading Role"]),
        ("bafta_actrice", "Meilleure actrice", ["BAFTA Award for Best Actress in a Leading Role"]),
        ("bafta_etranger", "Film non anglophone", ["BAFTA Award for Best Film Not in the English Language"]),
    ]),
    ("globes", "Golden Globes", [
        ("globe_drame", "Meilleur film dramatique", ["Golden Globe Award for Best Motion Picture – Drama", "Golden Globe Award for Best Motion Picture - Drama"]),
        ("globe_comedie", "Meilleure comédie ou comédie musicale", ["Golden Globe Award for Best Motion Picture – Musical or Comedy", "Golden Globe Award for Best Motion Picture - Musical or Comedy"]),
        ("globe_real", "Meilleure réalisation", ["Golden Globe Award for Best Director"]),
        ("globe_acteur", "Meilleur acteur dramatique", ["Golden Globe Award for Best Actor – Motion Picture Drama", "Golden Globe Award for Best Actor - Motion Picture Drama"]),
        ("globe_actrice", "Meilleure actrice dramatique", ["Golden Globe Award for Best Actress – Motion Picture Drama", "Golden Globe Award for Best Actress - Motion Picture Drama"]),
    ]),
]
# toutes les catégories : code -> (libellé complet, [noms Wikidata], cérémonie)
PRIX_TOUS = {}
for _c, _n, _l in CEREMONIES:
    for _k, _lib, _noms in _l:
        PRIX_TOUS[_k] = (PRIX[_k][0] if _k in PRIX else _lib if _k == "camera" else f"{_n} : {_lib}", _noms, _c)
