"""Note prédite : ce que tu mettrais probablement à un titre que tu n'as pas vu.

    note = départ + étirement + ce type de film + réalisateur + autres personnes, sagas, prix + proches/recos/amis + IA
           puis répartition calquée sur tes vraies notes

1. Départ : la moyenne brute IMDb / Letterboxd (×2), qui penche vers la plateforme que tu suis le mieux sur ce type de
   films (appris). Sans note du public (film pas encore sorti) : le public estimé, d'après les films qui partagent sa
   saga, son réalisateur, son scénariste, son chef op, ses acteurs et ses genres.
2. Étirement : quand le public monte d'un point, de combien montes-tu ?
3. Ce type de film : ton écart au public mesuré type par type (genres, thèmes comme « super-héros » ou « biopic »,
   genre × époque, thème × époque, deux genres ensemble, genre × niveau du public, notoriété), combiné en moyenne
   pondérée : un type précis et vu souvent pèse plus. Ta moyenne générale ne sert qu'en dernier recours.
4. Le réalisateur d'abord, puis les autres personnes (coefficients de métiers appris), les sagas, les prix. Les
   personnes que tu as étoilées partent d'un bonus appris par niveau d'étoiles, avec un petit minimum garanti.
   Plafond doux : ±1,5 pour une personne, ±2,5 pour un réalisateur.
5. Les films et histoires proches, les recommandations, tes amis (genre par genre), puis l'IA sur ce qui reste.
6. La répartition : tes 10 % de films prédits les plus hauts reçoivent les notes de tes 10 % réels, etc. (au dixième).

Les évaluations sont honnêtes : chaque film est prédit sans sa propre note (validation croisée).
"""
import math
import random
import time

MINI = 10
VERSION_IA = 10

PERSONNES = {"real", "scen", "acteur", "musique", "image", "montage", "pers"}
ROLES = ("scen", "musique", "image", "montage")
# coefficients de départ des métiers (part de l'écart retenue, en plus de la confiance) ; ajustés ensuite sur tes notes
COEF0 = {"real": 1.0, "scen": 0.8, "image": 0.85, "musique": 0.4, "montage": 0.4, "acteur": 0.5, "pers": 0.5}
ACTEURS_2 = 0.6                     # acteurs 4 à 6 : 0,6 × le coefficient des acteurs (0,5 → 0,3)
# pénalité ridge par famille : la confiance vaut n / (n + λ) (1 film 50 %, 3 films 75 %, 10 films 91 % pour les personnes)
LAMBDA = {"real": 1.0, "scen": 1.0, "acteur": 1.0, "musique": 1.0, "image": 1.0, "montage": 1.0, "pers": 1.0,
          "saga": 1, "prix": 2, "nom": 3, "aff": 8, "conseil": 2}
MAX_TRAITS = {"real": 3, "scen": 3, "acteur": 6, "musique": 2, "image": 2, "montage": 2}
FAM_KNN = {"real": 3.0, "scen": 2.0, "acteur": 1.4, "musique": 1.2, "image": 1.2, "montage": 1.0, "motcle": 1.0, "saga": 3.0,
           "genre": .4, "decennie": .3}
DEMI_VIE = 3.0
RECENT = 2.0                        # années pendant lesquelles une note garde tout son poids
GROUPES = {"real": {"real"}, "themes": {"prix", "nom", "saga", "conseil"}, "aff": {"aff"}}
GROUPE_DE = {f: g for g, fs in GROUPES.items() for f in fs}
# types de film : (importance, nombre de films pour une confiance de 50 %)
TYPES = {"genre": (1.0, 4), "motcle": (1.2, 12), "genre*decennie": (1.5, 6), "genre*genre": (1.2, 6), "genre*niveau": (1.2, 6),
         "notoriete": (0.8, 6), "decennie": (0.6, 6), "motcle*decennie": (1.5, 8), "cinephile": (1.2, 6)}
MINI_TYPE = {"genre": 3, "motcle": 8, "motcle*decennie": 5, "genre*decennie": 5, "genre*genre": 5, "genre*niveau": 5, "notoriete": 5,
             "decennie": 5, "cinephile": 5}
AMORTI_ECART, AMORTI_PART, AMORTI_POIDS = 3.0, 0.2, 0.3       # v50 : notes très basses et rares dans un type de film
HAUT_ETIRE = (8.3, 1.5)           # au-dessus de 8,3, l'écart est étiré ×1,5 (plus de 9 pour ce qui se détache vraiment)
CONTRASTE = 1.25                  # tes goûts tranchés : l'écart à ta moyenne est amplifié, vers le haut comme vers le bas
MINI_COEF = {"real": 1.0, "image": 0.65}
# tes réglages d'importance (1 à 10, 5 = ce que Silencio a appris) : ils multiplient ce qui est appris (note / 5)
IMPORTANCE = {"real": ("real",), "image": ("image",), "scen": ("scen",), "acteurs": ("acteur", "musique"),
              "sagas": ("saga", "prix", "nom", "conseil")}
IMP_SIGNAUX = {0: "proches", 1: "proches", 2: "proches", 3: "proches", 4: "amis", 5: "proches"}        # la réalisation et la photo ne descendent jamais sous ce coefficient
# les vrais sous-genres et thèmes de cinéma parmi les mots-clés TMDB (le reste — « réalisatrice », « adapté d'un roman »,
# « suite », « scène après le générique »… — ne dit rien de tes goûts et n'est pas utilisé)
SOUS_GENRES = {
    "superhero", "biography", "biopic", "music biopic", "slasher", "body horror", "neo-noir", "film noir", "heist", "time travel",
    "dystopia", "coming of age", "space opera", "cyberpunk", "steampunk", "zombie", "vampire", "werewolf", "found footage",
    "mockumentary", "surrealism", "surreal", "dream", "dreamlike", "avant-garde", "experimental", "experimental film", "psychedelic",
    "nonlinear timeline", "non-linear narrative", "metafiction", "mind-bending", "hallucination", "parallel universe", "time loop",
    "psychological thriller", "psychological horror", "psychological drama", "folk horror", "giallo", "cosmic horror",
    "lovecraftian", "survival", "survival horror", "post-apocalyptic future", "post-apocalyptic", "martial arts", "kung fu",
    "samurai", "wuxia", "musical", "romantic comedy", "sports", "boxing", "courtroom", "legal drama", "political thriller", "spy",
    "espionage", "serial killer", "true crime", "road movie", "road trip", "buddy cop", "christmas", "high school", "anime",
    "stop motion", "satire", "political satire", "black comedy", "dark comedy", "absurdism", "absurd", "existentialism",
    "whodunit", "murder mystery", "conspiracy", "revenge", "disaster", "monster", "kaiju", "alien invasion", "haunted house",
    "possession", "exorcism", "home invasion", "creature feature", "sword and sorcery", "fairy tale", "dark fantasy",
    "period drama", "costume drama", "historical drama", "war", "world war ii", "world war i", "vietnam war", "cold war",
    "spaghetti western", "western", "space", "artificial intelligence", "robot", "mafia", "gangster", "yakuza", "drug cartel",
    "police procedural", "detective", "private detective", "erotic thriller", "melodrama", "tragedy", "family drama",
    "slice of life", "small town", "prison", "prison escape", "submarine", "pirate", "cannibal", "mad scientist", "virtual reality",
    "simulation", "dark comedy", "cult film", "midnight movie", "grindhouse", "exploitation", "art house", "arthouse",
    "contemplative", "slow cinema", "atmospheric", "noir", "tech noir", "occult", "witch", "witchcraft", "ghost", "puppet",
}
SUFFIXES_GENRES = (" horror", " thriller", " comedy", " drama", " noir", " western", " musical", " war", " fantasy", " sci-fi")
ETIQUETTES_PROD = ("director", "based on", "sequel", "prequel", "remake", "reboot", "credits", "stinger", "independent film", "spin off",
                   "spin-off", "short film", "black and white", "3d", "imax", "female protagonist", "male protagonist", "woman", "lgbt",
                   "gay", "lesbian", "duringcredits", "aftercredits", "anthology", "shared universe", "live action", "female", "debut")


def theme_ok(nom):
    """Un mot-clé TMDB est-il un vrai sous-genre ou thème de cinéma ?"""
    n = (nom or "").strip().lower()
    if not n or any(b in n for b in ETIQUETTES_PROD):
        return False
    return n in SOUS_GENRES or n.endswith(SUFFIXES_GENRES)


ROLE_CRITERES = {"real": ("realisation",), "scen": ("scenario", "dialogues"), "acteur": ("jeu", "personnages"), "image": ("image",),
                 "musique": ("musique", "chansons"), "montage": ("montage",)}
POIDS_GLOBAL = 0.3
NOTORIETE = [(10000, "confidentiel"), (75000, "peu_connu"), (400000, "connu"), (10 ** 12, "blockbuster")]
PLAFOND_REAL, PLAFOND_PERS, PLAFOND_IMAGE = 2.5, 1.5, 1.9
ETOILES_MIN = {3: 0.2, 2: 0.12, 1: 0.06, 0: 0.02}
LAMBDA_ETOILE = 3.0
ESTIME = {"saga": 4.0, "real": 3.0, "scen": 1.5, "image": 1.0, "acteur": 0.7, "genre*decennie": 0.5, "genre": 0.3}
NIVEAUX = [(6.0, "bas"), (6.8, "moyen"), (7.4, "bon"), (8.0, "tres_bon"), (99, "excellent")]


def _niveau(p):
    for s, n in NIVEAUX:
        if p < s:
            return n
    return "excellent"


def notes_publiques(m):
    ir = float(m["ir"]) if m.get("ir") else None
    lb = float(m["lb"]) * 2 if m.get("lb") else None
    vt = float(m["vt"]) if (m.get("nv") or 0) >= 50 and m.get("vt") else None
    return ir, lb, vt


def base_publique(m):
    """La moyenne brute IMDb / Letterboxd (sur 10), sinon l'un des deux, sinon TMDB, sinon None."""
    ir, lb, vt = notes_publiques(m)
    if ir is not None and lb is not None:
        return (ir + lb) / 2
    return ir if ir is not None else lb if lb is not None else vt


public = base_publique  # (nom utilisé ailleurs)


def traits(m, prix=(), noms=()):
    """[(famille, id, poids)] : les traits d'une fiche qui disent quelque chose de tes goûts, combinaisons comprises.
    (Pas de pays, de langue, de format, de durée ni de sociétés : ils ne disent rien de ce que tu vas penser d'un film.)"""
    eq = m.get("eq") or {}
    t = []
    pers = set()
    reals = [str(i) for i in (m.get("re") or eq.get("real") or eq.get("createur") or [])[:MAX_TRAITS["real"]]]
    for i in reals:
        t.append(("real", i, 1.0))
        pers.add(i)
    for fam in ROLES:
        for i in (eq.get(fam) or [])[:MAX_TRAITS[fam]]:
            t.append((fam, str(i), 1.0))
            pers.add(str(i))
    for o, i in enumerate((m.get("ca") or [])[:MAX_TRAITS["acteur"]]):
        t.append(("acteur", str(i), 1.0 if o < 3 else ACTEURS_2))
        pers.add(str(i))
    t += [("pers", i, 1.0) for i in pers]
    genres = [str(g) for g in (m.get("g") or [])[:4]]
    t += [("genre", g, 1.0) for g in genres]
    t += [("motcle", str(k), 0.6) for k in (m.get("mc") or [])[:40]]
    dec = str(m["a"] // 10 * 10) if m.get("a") else None
    if dec:
        t.append(("decennie", dec, 1.0))
    if m.get("col"):
        t.append(("saga", str(m["col"]), 1.0))
    t += [("prix", p, 1.0) for p in prix]
    t += [("nom", p, 1.0) for p in noms if p not in prix]
    pub = base_publique(m)
    niv = _niveau(pub) if pub is not None else None
    # combinaisons
    for g in genres:
        if niv:
            t.append(("genre*niveau", f"{g}|{niv}", 1.0))
        if dec:
            t.append(("genre*decennie", f"{g}|{dec}", 1.0))
        for r in reals:
            t.append(("real*genre", f"{r}|{g}", 1.0))
    for a in range(len(genres)):
        for b in range(a + 1, len(genres)):
            x, y = sorted((genres[a], genres[b]))
            t.append(("genre*genre", f"{x}|{y}", 1.0))
    vus, res = set(), []
    for f in t:
        if (f[0], f[1]) not in vus:
            vus.add((f[0], f[1]))
            res.append(f)
    return res


def segments_affinite(m):
    """Les segments où l'on apprend si tu suis plutôt IMDb ou Letterboxd."""
    s = ["tout"] + ["g:" + str(g) for g in (m.get("g") or [])[:4]] + ["r:" + str(r) for r in (m.get("re") or [])[:2]]
    if m.get("a"):
        s.append("d:" + str(m["a"] // 10 * 10))
    return s


def _plafond(c, L):
    """Plafond doux : rien ne change jusqu'à 60 % du plafond, puis l'effet s'écrase en approchant du plafond."""
    a = abs(c)
    if a <= 0.6 * L:
        return c
    return math.copysign(0.6 * L + 0.4 * L * math.tanh((a - 0.6 * L) / (0.4 * L)), c)


def notoriete(m):
    v = m.get("iv") or 0
    if not v:
        return None
    for s_, n in NOTORIETE:
        if v < s_:
            return n
    return "blockbuster"


SUIVIS_MINI, SUIVIS_K, SUIVIS_FORCE, SUIVIS_PLAFOND = 4, 3.0, 0.45, 0.45
SUIVIS_POIDS = {"genre": 0.6, "genre*decennie": 1.4, "motcle": 0.8}
PRIO_UNITE, PRIO_PLAFOND, ENVIE_MAX = 0.25, 1.1, 0.7


def _types_gout(m, themes_ok=None):
    """Les types sur lesquels on mesure les goûts de tes suivis : genres, genre × décennie, thèmes."""
    g = [str(x) for x in (m.get("g") or [])[:3]]
    t = [("genre", x) for x in g]
    if m.get("a"):
        t += [("genre*decennie", f"{x}|{m['a'] // 10 * 10}") for x in g]
    t += [("motcle", str(k)) for k in (m.get("mc") or [])[:15] if themes_ok is None or str(k) in themes_ok]
    return t


def _ressemblance(m, e, themes_ok=None):
    """0 à 1 : à quel point un film ressemble à une envie (genres, thèmes, époque)."""
    g1, g2 = {str(x) for x in (m.get("g") or [])}, {str(x) for x in (e.get("g") or [])}
    k1 = {str(x) for x in (m.get("mc") or [])[:40] if themes_ok is None or str(x) in themes_ok}
    k2 = {str(x) for x in (e.get("mc") or []) if themes_ok is None or str(x) in themes_ok}
    jg = len(g1 & g2) / len(g1 | g2) if g1 | g2 else 0.0
    jk = min(1.0, 3.0 * len(k1 & k2) / max(1, len(k2))) if k2 else 0.0
    dec = 1.0 if m.get("a") and e.get("a") and m["a"] // 10 == int(e["a"]) // 10 else 0.0
    return 0.5 * jg + 0.35 * jk + 0.15 * dec


def types_film(m, themes_ok=None):
    """[(famille, id)] : les « types » d'un film, sur lesquels on mesure ton écart au public."""
    g = [str(x) for x in (m.get("g") or [])[:4]]
    dec = str(m["a"] // 10 * 10) if m.get("a") else None
    pub = base_publique(m)
    niv = _niveau(pub) if pub is not None else None
    mcs = [str(k) for k in (m.get("mc") or [])[:40] if themes_ok is None or str(k) in themes_ok]
    t = [("genre", x) for x in g] + [("motcle", k) for k in mcs]
    if dec:
        t.append(("decennie", dec))
        t += [("genre*decennie", f"{x}|{dec}") for x in g]
        t += [("motcle*decennie", f"{k}|{dec}") for k in mcs]
    if niv:
        t += [("genre*niveau", f"{x}|{niv}") for x in g]
    for a in range(len(g)):
        for b in range(a + 1, len(g)):
            x, y = sorted((g[a], g[b]))
            t.append(("genre*genre", f"{x}|{y}"))
    no = notoriete(m)
    if no:
        t.append(("notoriete", no))
    ir, lb, _ = notes_publiques(m)
    if ir is not None and lb is not None:          # ce que les cinéphiles (Letterboxd) aiment plus que le grand public (IMDb)
        d = lb - ir
        t.append(("cinephile", "fort" if d >= 0.6 else "modere" if d >= 0.25 else "grand_public" if d <= -0.4 else "neutre"))
    return t


def traits_estime(m):
    """Ce qui sert à estimer la note du public d'un film qui n'en a pas encore."""
    eq = m.get("eq") or {}
    t = []
    if m.get("col"):
        t.append(("saga", str(m["col"])))
    t += [("real", str(i)) for i in (m.get("re") or eq.get("real") or eq.get("createur") or [])[:2]]
    t += [("scen", str(i)) for i in (eq.get("scen") or [])[:2]]
    t += [("image", str(i)) for i in (eq.get("image") or [])[:1]]
    t += [("acteur", str(i)) for i in (m.get("ca") or [])[:3]]
    g = [str(x) for x in (m.get("g") or [])[:3]]
    if m.get("a"):
        t += [("genre*decennie", f"{x}|{m['a'] // 10 * 10}") for x in g]
    t += [("genre", x) for x in g]
    return t


# ------------------------------------------------------------------ petites régressions (sans numpy)
def _inverse(A):
    n = len(A)
    M = [list(A[i]) + [1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        if abs(M[p][c]) < 1e-12:
            M[p][c] = 1e-12
        M[c], M[p] = M[p], M[c]
        piv = M[c][c]
        M[c] = [x / piv for x in M[c]]
        for r in range(n):
            if r != c and M[r][c]:
                f = M[r][c]
                M[r] = [a - f * b for a, b in zip(M[r], M[c])]
    return [row[n:] for row in M]


def _ridge_dense(X, y, lam, poids):
    """Petite ridge sans constante ; renvoie (beta, prédictions « un laissé de côté » exactes)."""
    n, p = len(X), len(X[0]) if X else 0
    if not n or not p:
        return [0.0] * p, [0.0] * n
    A = [[sum(w * x[i] * x[j] for x, w in zip(X, poids)) + (lam if i == j else 0.0) for j in range(p)] for i in range(p)]
    b = [sum(w * x[i] * yy for x, yy, w in zip(X, y, poids)) for i in range(p)]
    Ai = _inverse(A)
    beta = [sum(Ai[i][j] * b[j] for j in range(p)) for i in range(p)]
    loo = []
    for x, yy, w in zip(X, y, poids):
        pr = sum(bb * xx for bb, xx in zip(beta, x))
        h = w * sum(x[i] * sum(Ai[i][j] * x[j] for j in range(p)) for i in range(p))
        loo.append(yy - (yy - pr) / max(1e-6, 1 - h))
    return beta, loo


# ------------------------------------------------------------------ arbres (gradient boosting)
def _seuils(colonne, nb=15):
    v = sorted(colonne)
    return sorted({v[int(len(v) * k / (nb + 1))] for k in range(1, nb + 1)})


def _ranger(x, seuils):
    res = []
    for v, s in zip(x, seuils):
        b = 0
        while b < len(s) and v > s[b]:
            b += 1
        res.append(b)
    return res


def _arbre(Xb, g, lignes, prof, colonnes, nbins, min_feuille=12, lam=8.0):
    n = len(lignes)
    tot = sum(g[i] for i in lignes)
    if prof == 0 or n < 2 * min_feuille:
        return tot / (n + lam)
    best = None
    base = tot * tot / (n + lam)
    for f in colonnes:
        hs, hc = [0.0] * nbins, [0] * nbins
        for i in lignes:
            b = Xb[i][f]
            hs[b] += g[i]
            hc[b] += 1
        cs, cc = 0.0, 0
        for b in range(nbins - 1):
            cs += hs[b]
            cc += hc[b]
            if cc < min_feuille:
                continue
            if n - cc < min_feuille:
                break
            gain = cs * cs / (cc + lam) + (tot - cs) ** 2 / (n - cc + lam) - base
            if best is None or gain > best[0]:
                best = (gain, f, b)
    if not best or best[0] <= 1e-6:
        return tot / (n + lam)
    _, f, b = best
    return [f, b, _arbre(Xb, g, [i for i in lignes if Xb[i][f] <= b], prof - 1, colonnes, nbins, min_feuille, lam),
            _arbre(Xb, g, [i for i in lignes if Xb[i][f] > b], prof - 1, colonnes, nbins, min_feuille, lam)]


def _valeur(a, xb):
    while isinstance(a, list):
        a = a[2] if xb[a[0]] <= a[1] else a[3]
    return a


def _boosting(Xb, y, tours=120, prof=3, pas=0.06, seed=7):
    rnd = random.Random(seed)
    n, p = len(Xb), len(Xb[0]) if Xb else 0
    nbins = 1 + max((max(r) for r in Xb), default=0)
    pred, arbres = [0.0] * n, []
    for _ in range(tours):
        g = [yy - pp for yy, pp in zip(y, pred)]
        lignes = [i for i in range(n) if rnd.random() < 0.7]
        cols = [j for j in range(p) if rnd.random() < 0.6] or list(range(p))
        a = _arbre(Xb, g, lignes, prof, cols, nbins)
        arbres.append(a)
        for i in range(n):
            pred[i] += pas * _valeur(a, Xb[i])
    return arbres


class Modele:
    def __init__(self, notes, metas, details=None, amis=None, prix=None, dates=None, duels=None, recos=None, ia=None,
                 lourd=False, coeurs=None, noms=None, etoiles=None, themes_ok=None, conseils=None, contraste=None, importance=None,
                 metas_ext=None, priorites=None, envies=None):
        t0 = time.time()
        self.metas_ext = metas_ext or {}
        self.priorites = priorites if isinstance(priorites, dict) else {}
        self.envies = [e for e in (envies or []) if isinstance(e, dict)]
        self.gouts_suivis = {}
        self.metas, self.details, self.prix, self.noms = metas, details or {}, prix or {}, noms or {}
        self.amis, self.recos_ext, self.coeurs = amis or {}, recos or {}, coeurs or {}
        self.etoiles = {str(k): int(v) for k, v in (etoiles or {}).items()}
        self.themes_ok = set(themes_ok) if themes_ok is not None else None
        self.contraste = float(contraste) if contraste else CONTRASTE
        self.importance = {}
        for k, v in (importance or {}).items():
            try:
                self.importance[str(k)] = min(2.0, max(0.2, float(v) / 5.0))
            except (TypeError, ValueError):
                pass
        self.imp_fam = {}                      # appliqué après l'apprentissage (vide pendant les réglages automatiques)
        self.conseils = {c: list(v) for c, v in (conseils or {}).items() if v}
        self.films = [(c, float(n), metas[c]) for c, n in notes.items() if n is not None and metas.get(c)]
        self.n = len(self.films)
        self.cles = [c for c, _, _ in self.films]
        self.idx = {c: i for i, c in enumerate(self.cles)}
        self.y = [n for _, n, _ in self.films]
        self.note_de = dict(zip(self.cles, self.y))
        self.mu = sum(self.y) / self.n if self.n else 6.5
        self.m_b = 7.0
        self.beta, self.feat, self.lam = [], {}, []
        self.loo, self.mae, self.mae_base, self.biais, self.a_demi, self.a_un = {}, None, None, 0.0, None, None
        self.arbres, self.pas, self.ia_info, self.w2 = [], 0.06, None, [0.0] * 6
        self.st = {"N": {}}
        self.facteurs, self.part9 = {}, 0.0
        self.pente, self.S, self.g, self.rep, self.P_pub, self.mu_etoile = 0.0, {}, 0.0, None, {}, {}
        if self.n < 3:
            return
        # poids des notes : les récentes comptent plus
        auj = time.time()
        self.poids, anciens = [], []
        for c in self.cles:
            d = (dates or {}).get(c) or ""
            try:
                age = max(0.0, (auj - time.mktime(time.strptime(d[:10], "%Y-%m-%d"))) / (365.25 * 86400)) if len(d) >= 10 else 3.0
            except ValueError:
                age = 3.0
            # v44 : tes goûts récents comptent plus : pleine valeur sur 2 ans, puis moitié tous les 3 ans (au moins 1/5)
            self.poids.append(1.0 if age <= RECENT else max(0.2, 0.5 ** ((age - RECENT) / DEMI_VIE)))
            anciens.append(max(0.25, 0.5 ** (age / 4.0)))
        # même poids moyen qu'avant (la régularisation reste calibrée) : seule la répartition dans le temps change
        if self.poids and sum(self.poids):
            r = sum(anciens) / sum(self.poids)
            self.poids = [p * r for p in self.poids]
        yy = list(self.y)
        for k, c in enumerate(self.cles):
            if duels and c in duels:
                yy[k] = min(10.0, max(0.5, yy[k] + 0.2 * math.tanh(duels[c])))
        sp = sum(self.poids)
        self.mu = sum(w * y for w, y in zip(self.poids, self.y)) / sp
        # ---- 1. le départ : la note du public, ou le public estimé
        pubs = [base_publique(m) for _, _, m in self.films]
        avec = [k for k in range(self.n) if pubs[k] is not None]
        self.m_b = (sum(self.poids[k] * pubs[k] for k in avec) / sum(self.poids[k] for k in avec)) if avec else self.mu
        for k in avec:
            for t in traits_estime(self.films[k][2]):
                e = self.P_pub.setdefault(t, [0.0, 0])
                e[0] += pubs[k]
                e[1] += 1
        self.base = [pubs[k] if pubs[k] is not None else self._estimer(self.films[k][2])[0] for k in range(self.n)]
        self.xb = [b - self.m_b for b in self.base]
        self.r0 = [yy[k] - self.base[k] for k in range(self.n)]
        self.ty = [types_film(m, self.themes_ok) for _, _, m in self.films]
        # ---- 2. les traits (personnes, sagas, prix, plateforme) en colonnes creuses
        self.tr = {c: traits(m, self.prix.get(c, ()), self.noms.get(c, ())) for c, _, m in self.films}
        self.lignes = lignes = [self._ligne(c, m, creer=True) for c, _, m in self.films]
        p = len(self.feat)
        self.cols = [[] for _ in range(p)]
        for i, l in enumerate(lignes):
            for j, x in l:
                self.cols[j].append((i, x))
        self.fam_de, self.pid_de = [None] * p, [None] * p
        for (fam, i), j in self.feat.items():
            self.fam_de[j] = fam
            if fam in PERSONNES:
                self.pid_de[j] = i
        self.cols_real = [j for j in range(p) if self.fam_de[j] == "real"]
        self.cols_autres = [j for j in range(p) if self.fam_de[j] != "real"]
        self.stat = [None] * p
        for j, col in enumerate(self.cols):
            n, sy, sb = 0, 0.0, 0.0
            for i, x in col:
                n += 1
                sy += self.y[i]
                sb += self.base[i]
            self.stat[j] = (n, sy / n if n else 0.0, sb / n if n else 0.0)
        self.st = {"N": {k: self.stat[j][0] for k, j in self.feat.items() if k[0] != "aff"}}
        for t in {t for l in self.ty for t in l}:
            if t[0] in ("genre", "motcle"):
                self.st["N"][t] = sum(1 for l in self.ty if t in l)
        self.mult = {g: 1.0 for g in GROUPES}
        self.coefs = dict(COEF0)
        self.facteurs = self._facteurs_details()
        for r, f in self.facteurs.get("roles", {}).items():       # tes notes détaillées : le point de départ des coefficients
            self.coefs[r] = max(MINI_COEF.get(r, 0.0), COEF0[r] * f)
        self.prior, self.plancher = [0.0] * p, [None] * p
        self._appliquer_coefs()
        self._appliquer_mult()
        tous = list(range(self.n))
        ordre = list(range(self.n))
        random.Random(5).shuffle(ordre)
        # les étoiles : de combien tes films avec une personne étoilée dépassent ce que le départ, l'étirement et le
        # type prévoient, niveau par niveau ; ce chiffre devient le point de départ de chaque personne étoilée
        pente, S, g = self._etape_types(tous)
        u = [self.r0[i] - pente * self.xb[i] - self._decalage(self.ty[i], S, g) for i in tous]
        par_niv = {}
        for j in range(p):
            pid = self.pid_de[j]
            if self.fam_de[j] == "pers" and pid in self.etoiles:
                col = self.cols[j]
                n = len(col)
                moy = sum(u[i] for i, _ in col) / n
                e = par_niv.setdefault(self.etoiles[pid], [0.0, 0.0])
                e[0] += moy * n / (n + 1)
                e[1] += n / (n + 1)
        for niv, mini in ETOILES_MIN.items():
            e = par_niv.get(niv)
            self.mu_etoile[niv] = round(max(mini, e[0] / e[1] if e and e[1] else mini), 3)
        for j in range(p):
            pid = self.pid_de[j]
            if self.fam_de[j] == "pers" and pid in self.etoiles:
                self.prior[j] = self.mu_etoile[self.etoiles[pid]]
                self.plancher[j] = ETOILES_MIN[self.etoiles[pid]]

        def erreur_cv(nb=3):
            tot = 0.0
            for b in range(nb):
                test = ordre[b::nb]
                ts = set(test)
                app = [i for i in tous if i not in ts]
                etat = self._ajuster(app, passes=8)
                tot += sum(self.poids[i] * abs(self.r0[i] - self._prevoir(i, etat)) for i in test)
            return tot

        recu = (ia or {}).get("mult") if (ia or {}).get("v") == VERSION_IA else None
        if recu and not lourd:
            self.mult.update(recu)                  # réglages calculés sur le PC : pas besoin de les refaire
            self.coefs.update((ia or {}).get("coefs") or {})
            self._appliquer_mult()
            self._appliquer_coefs()
        elif self.n >= 40:
            meilleure = erreur_cv()

            def chercher(lire, ecrire, facteurs, bornes):
                """Essaie de baisser puis de monter un réglage, tant que l'erreur (sur des films mis de côté) diminue."""
                nonlocal meilleure
                for f in facteurs:
                    bouge = False
                    for _ in range(4):
                        v0 = lire()
                        v1 = min(bornes[1], max(bornes[0], v0 * f))
                        if v1 == v0:
                            break
                        ecrire(v1)
                        e = erreur_cv()
                        if e < meilleure - 1e-9:
                            meilleure, bouge = e, True
                        else:
                            ecrire(v0)
                            break
                    if bouge:
                        return

            for r in COEF0:
                def ecrire_coef(v, r=r):
                    self.coefs[r] = v
                    self._appliquer_coefs()
                chercher(lambda r=r: self.coefs[r], ecrire_coef, (1.4, 0.7) if r in MINI_COEF else (0.6, 1.5),
                         (MINI_COEF[r], 2.0) if r in MINI_COEF else (0.05, 1.6))
            for g_ in GROUPES:
                def ecrire_mult(v, g_=g_):
                    self.mult[g_] = v
                    self._appliquer_mult()
                chercher(lambda g_=g_: self.mult[g_], ecrire_mult, (2.0, 0.5), (0.5, 4.0) if g_ == "real" else (0.25, 16.0))
        etat = self._ajuster(tous)
        self.pente, self.S, self.g, self.beta = etat
        self._W = [sum(self.poids[i] * x * x for i, x in col) for col in self.cols]
        # tes réglages d'importance s'appliquent maintenant, sur ce qui a été appris
        self.imp_fam = {f: self.importance[k] for k, fs in IMPORTANCE.items() if k in self.importance for f in fs}
        self.imp_type = self.importance.get("type", 1.0)
        self.imp_s2 = [self.importance.get(IMP_SIGNAUX[k], 1.0) for k in range(6)]
        # prédictions honnêtes : chaque film est prédit par un modèle qui n'a pas vu sa note (validation croisée en 5 blocs)
        s1_cv, comp_cv = [0.0] * self.n, [None] * self.n
        for b in range(5):
            test = set(ordre[b::5])
            app = [i for i in tous if i not in test]
            et = self._ajuster(app, passes=8, depart=self.beta)
            for i in test:
                comp_cv[i] = self._prevoir(i, et, parts=True)
                s1_cv[i] = sum(comp_cv[i])
        res1 = [self.r0[k] - s1_cv[k] for k in range(self.n)]
        self.res1 = dict(zip(self.cles, res1))
        # ---- 3. films/histoires proches, recommandations, amis : sur ce qui reste
        self._index_proches()
        self.part9 = sum(1 for c in self.cles if self.note_de[c] >= 9 or self.coeurs.get(c)) / self.n
        self.rbrut = dict(zip(self.cles, self.r0))          # accord avec un ami : mesuré sur ton écart au public, brut
        self.amis_k = self._amis_stats()
        self.gouts_suivis = self._gouts_suivis()
        X2 = [self._signaux2(c, m, exclure=c) for c, _, m in self.films]
        self.w2, _ = _ridge_dense(X2, res1, 1.5 + 0.005 * self.n, self.poids)
        self.w2 = [max(0.0, w) for w in self.w2]
        s2_cv = [sum(w * x * f for w, x, f in zip(self.w2, X2[k], self.imp_s2)) for k in range(self.n)]
        res2 = [res1[k] - s2_cv[k] for k in range(self.n)]
        honnete = [self.base[k] + s1_cv[k] + s2_cv[k] for k in range(self.n)]
        # ---- 4. l'IA (arbres) sur ce qui reste encore ; elle voit la fiche ET tes goûts (calculés sans la note du film)
        Z = [self._entree_ia(self.films[k][2], self.base[k], comp_cv[k], X2[k], pubs[k] is None) for k in range(self.n)]
        self.seuils = [_seuils([z[j] for z in Z]) for j in range(len(Z[0]))]
        Zb = [_ranger(z, self.seuils) for z in Z]
        if lourd and self.n >= 60:
            tours = 320 if self.n >= 300 else 160
            prof = 4 if self.n >= 200 else 3
            ordre3 = list(range(self.n))
            random.Random(3).shuffle(ordre3)
            cv = [0.0] * self.n
            for b in range(3):
                test = set(ordre3[b::3])
                app = [i for i in range(self.n) if i not in test]
                arb = _boosting([Zb[i] for i in app], [res2[i] for i in app], tours=tours, prof=prof, pas=self.pas)
                for i in test:
                    cv[i] = self.pas * sum(_valeur(a, Zb[i]) for a in arb)
            avec = [h + c for h, c in zip(honnete, cv)]
            err = lambda l: sum(abs(self._borne(v) - self.y[k]) for k, v in enumerate(l))
            utile = err(avec) < err(honnete) - 0.002 * self.n      # l'IA n'est gardée que si elle fait mieux, prouvé sur des films qu'elle n'a pas vus
            self.ia_info = {"v": VERSION_IA, "t": time.time(), "n": self.n, "tours": tours, "prof": prof, "utile": utile}
            if utile:
                self.arbres = _boosting(Zb, res2, tours=tours, prof=prof, pas=self.pas)
                honnete = avec
        elif ia and ia.get("v") == VERSION_IA:
            if ia.get("arbres") and len(ia.get("seuils") or []) == len(Z[0]):
                self.arbres, self.seuils = ia["arbres"], ia["seuils"]
                honnete = [h + self.pas * sum(_valeur(a, _ranger(z, self.seuils)) for a in self.arbres) for h, z in zip(honnete, Z)]
            self.ia_info = {k: ia.get(k) for k in ("v", "t", "n", "tours", "prof", "utile")}
            self.ia_info["recue"] = True
        # ---- 5. la répartition : tes films prédits les plus hauts reçoivent les notes de tes films les plus hauts
        self.honnete = dict(zip(self.cles, honnete))
        self._repartition(honnete)
        fin = [self._borne(self._mapper(h)) for h in honnete]
        self.loo = dict(zip(self.cles, fin))
        ec = [abs(fin[k] - self.y[k]) for k in range(self.n)]
        self.mae = sum(ec) / self.n
        self.mae_base = sum(abs(self._borne(self.base[k]) - self.y[k]) for k in range(self.n)) / self.n
        self.mae_somme = sum(abs(self._borne(honnete[k]) - self.y[k]) for k in range(self.n)) / self.n   # avant la répartition
        self.biais = sum(fin[k] - self.y[k] for k in range(self.n)) / self.n
        self.a_demi = sum(1 for e in ec if e <= 0.5) / self.n
        self.a_un = sum(1 for e in ec if e <= 1.0) / self.n
        # ---- coup de cœur probable : la part de coups de cœur selon la note prédite
        nc = sum(1 for c in self.cles if self.coeurs.get(c))
        self.taux_coeur = (nc + 1) / (self.n + 2)
        self.coeur_bins = {}
        for k, c in enumerate(self.cles):
            b = round(fin[k] * 2) / 2
            e = self.coeur_bins.setdefault(b, [0, 0])
            e[0] += 1 if self.coeurs.get(c) else 0
            e[1] += 1
        self.duree = round(time.time() - t0, 2)

    # -------------------------------------------------------------- briques
    def _estimer(self, m):
        """Le public estimé d'un film sans note : moyenne pondérée des notes du public des films qui partagent sa saga,
        son réalisateur, son scénariste, son chef op, ses acteurs et ses genres."""
        num, den, src = POIDS_GLOBAL * self.m_b, POIDS_GLOBAL, []
        for t in traits_estime(m):
            e = self.P_pub.get(t)
            if e:
                moy, n = e[0] / e[1], e[1]
                w = ESTIME[t[0]] * n / (n + 1.0)
                num += w * moy
                den += w
                src.append((t[0], t[1], round(moy, 2), n, w))
        tot = den
        src = [{"famille": f, "id": i, "moy": mo, "n": n, "poids": round(w / tot, 2)} for f, i, mo, n, w in sorted(src, key=lambda x: -x[4])]
        return num / den, src

    def _depart(self, m):
        b = base_publique(m)
        if b is not None:
            return b, None
        if not self.P_pub:
            return self.mu, []
        return self._estimer(m)

    def _base(self, m):
        return self._depart(m)[0]

    def _stats_types(self, idx, u):
        """Par type : [Σ écart, Σ poids, nb de films, Σ tes notes, Σ public, confiance, écart (tiré vers 0 s'il y a peu de films),
        Σ poids des 8,5+, part des 8,5+, notes très basses amorties]."""
        S, L = {}, {}
        sw = sg = 0.0
        for i in idx:
            w = self.poids[i]
            sw += w
            sg += w * u[i]
            for t in self.ty[i]:
                l = L.get(t)
                if l is None:
                    l = L[t] = []
                l.append(i)
        for t, l in L.items():
            if len(l) < MINI_TYPE.get(t[0], 1) or t[0] not in TYPES:
                continue
            amort = self._amortis(l)
            e = S[t] = [0.0, 0.0, len(l), 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, len(amort)]
            for i in l:
                w = self.poids[i] * amort.get(i, 1.0)
                e[0] += w * u[i]
                e[1] += w
                e[3] += w * self.y[i]
                e[4] += w * self.base[i]
                if self.y[i] >= 8.5:
                    e[7] += w
            K = TYPES[t[0]][1]
            e[5] = e[2] / (e[2] + K)
            e[6] = e[0] / (e[1] + K / 2)
            e[8] = e[7] / e[1]                       # part de tes 8,5+ dans ce type
            if e[6] < 0:                             # un malus s'efface quand tu as aussi de gros coups de cœur dans ce type
                e[6] *= max(0.0, 1.0 - 2.5 * e[8])
        return S, (sg / sw if sw else 0.0)

    def _amortis(self, l):
        """v50 : dans un type de film (« SF des années 80 »), une note très basse isolée ne dit pas grand-chose du type :
        une ou deux déceptions au milieu de films que tu aimes ne font plus chuter tout le type. Une note est amortie
        (comptée à 30 %) quand elle est au moins 3 points sous ta note du milieu pour ce type ET que ces notes très
        basses restent rares (au plus 1 film sur 5). Si elles sont nombreuses, c'est un vrai goût : elles comptent en plein."""
        if len(l) < 5:
            return {}
        ys = sorted(self.y[i] for i in l)
        med = ys[len(ys) // 2]
        bas = [i for i in l if self.y[i] <= med - AMORTI_ECART]
        if not bas or len(bas) > max(1, int(AMORTI_PART * len(l))):
            return {}
        return {i: AMORTI_POIDS for i in bas}

    def _decalage(self, types, S, g, detail=False):
        """Ton écart au public pour ce type de film : moyenne pondérée des écarts mesurés type par type."""
        fams = {}
        for t in types:
            e = S.get(t)
            if e is None:
                continue
            c = e[5]
            f = fams.get(t[0])
            if f is None:
                f = fams[t[0]] = [0.0, 0.0, 0.0, []]
            f[0] += c * e[6]
            f[1] += c
            if c > f[2]:
                f[2] = c
            if detail:
                f[3].append((t, c, e))
        num, den = POIDS_GLOBAL * g, POIDS_GLOBAL
        for fam, f in fams.items():
            w = TYPES[fam][0] * f[2]
            num += w * f[0] / f[1]
            den += w
        v = num / den
        if not detail:
            return v
        parts = []
        for fam, (scd, sc, cm, l) in fams.items():
            wf = TYPES[fam][0] * cm / den
            for t, c, e in l:
                parts.append({"famille": t[0], "id": t[1], "ecart": round(e[0] / e[1], 2), "retenu": round(e[6], 2), "n": e[2], "hautes": round(e[8], 2),
                              "ta_moy": round(e[3] / e[1], 2), "pub_moy": round(e[4] / e[1], 2), "confiance": round(c, 2), "amortis": e[9],
                              "poids": round(wf * c / sc, 3), "c": round(wf * c / sc * e[6], 3)})
        parts.sort(key=lambda d: -abs(d["c"]))
        return v, parts, round(POIDS_GLOBAL / den, 3), round(g, 2)

    def _etape_types(self, idx):
        """Étirement et décalage par type, ajustés ensemble (quelques allers-retours)."""
        pente = 0.0
        for _ in range(4):
            u = [self.r0[i] - pente * self.xb[i] for i in range(self.n)]
            S, g = self._stats_types(idx, u)
            num = den = 0.0
            for i in idx:
                w = self.poids[i]
                num += w * self.xb[i] * (self.r0[i] - self._decalage(self.ty[i], S, g))
                den += w * self.xb[i] ** 2
            pente = num / (den + 1.0)
        u = [self.r0[i] - pente * self.xb[i] for i in range(self.n)]
        S, g = self._stats_types(idx, u)
        return pente, S, g

    def _ajuster(self, idx, passes=18, depart=None):
        pente, S, g = self._etape_types(idx)
        r1 = [0.0] * self.n
        for i in idx:
            r1[i] = self.r0[i] - pente * self.xb[i] - self._decalage(self.ty[i], S, g)
        # le réalisateur d'abord, puis le reste sur ce qu'il laisse
        beta = self._descente(self.lignes, r1, idx, depart=depart, passes=passes, cols=self.cols_real)
        beta = self._descente(self.lignes, r1, idx, depart=beta, passes=passes, cols=self.cols_autres)
        return pente, S, g, beta

    def _prevoir(self, i, etat, parts=False):
        pente, S, g, beta = etat
        a, b = pente * self.xb[i], self._decalage(self.ty[i], S, g) * getattr(self, "imp_type", 1.0)
        reel, reste = self._somme(self.lignes[i], beta)
        return (a, b, reel, reste) if parts else a + b + reel + reste

    def _somme(self, l, beta, extra=None, detail=False):
        """(part des réalisateurs, le reste) avec le plafond doux par personne (±2,5 réalisateur, ±1,5 sinon)."""
        reel = reste = 0.0
        par, reals, images = {}, set(), set()
        imp = self.imp_fam
        for j, x in l:
            c = beta[j] * x
            if imp:
                c *= imp.get(self.fam_de[j], 1.0)
            pid = self.pid_de[j]
            if pid is None:
                reste += c
            else:
                par[pid] = par.get(pid, 0.0) + c
                if self.fam_de[j] == "real":
                    reals.add(pid)
                elif self.fam_de[j] == "image":
                    images.add(pid)
        for pid, c in (extra or {}).items():
            par[pid] = par.get(pid, 0.0) + c
        caps = {}
        for pid, c in par.items():
            v = _plafond(c, PLAFOND_REAL if pid in reals else PLAFOND_IMAGE if pid in images else PLAFOND_PERS)
            if pid in self.etoiles:                  # une personne étoilée garde toujours un petit bonus, tous rôles confondus
                v = max(v, ETOILES_MIN[self.etoiles[pid]])
            caps[pid] = (c, v)
            if pid in reals:
                reel += v
            else:
                reste += v
        return (reel, reste, caps) if detail else (reel, reste)

    def _repartition(self, honnete):
        if self.n < 30:
            self.rep = None
            return
        Y = sorted(min(10.0, max(0.5, y + d)) for y in self.y for d in (-0.2, -0.1, 0.0, 0.1, 0.2))
        P = sorted(honnete)
        q = lambda l, a: l[min(len(l) - 1, int(a * (len(l) - 1)))] + (l[min(len(l) - 1, int(a * (len(l) - 1)) + 1)] - l[min(len(l) - 1, int(a * (len(l) - 1)))]) * (a * (len(l) - 1) - int(a * (len(l) - 1)))
        xs, ys = [], []
        for k in range(101):
            a = k / 100
            x, yv = q(P, a), q(Y, a)
            if xs and x <= xs[-1] + 1e-9:
                ys[-1] = (ys[-1] + yv) / 2
                continue
            xs.append(x)
            ys.append(yv)
        self.rep = (xs, ys) if len(xs) >= 5 else None

    def _mapper(self, v):
        v = self._mapper_brut(v)
        mu = getattr(self, "mu", 6.5)
        v = mu + (v - mu) * getattr(self, "contraste", CONTRASTE)     # amplifie ce que tu aimes et ce que tu n'aimes pas
        s_, f = HAUT_ETIRE
        return s_ + (v - s_) * f if v > s_ else v

    def _mapper_brut(self, v):
        if not self.rep:
            return v
        xs, ys = self.rep
        if v <= xs[0]:
            return ys[0] + (v - xs[0])
        if v >= xs[-1]:
            return ys[-1] + (v - xs[-1])
        lo, hi = 0, len(xs) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if xs[mid] <= v:
                lo = mid
            else:
                hi = mid
        t = (v - xs[lo]) / (xs[hi] - xs[lo])
        return ys[lo] + t * (ys[hi] - ys[lo])

    def _facteurs_details(self):
        """Tes notes détaillées : quels critères vont avec ta note finale (corrélation, écart entre tes films aimés et les
        autres), et un facteur par métier pour le point de départ des coefficients (image → chef op, musique → compositeur…)."""
        par = {}
        for c in self.cles:
            d = self.details.get(c) or {}
            for k, v in d.items():
                try:
                    v = float(v)
                except (TypeError, ValueError):
                    continue
                if v > 0:
                    par.setdefault(k, []).append((v, self.note_de[c]))
        crit = []
        for k, l in par.items():
            if len(l) < 8:
                continue
            xs, ys = [a for a, _ in l], [b for _, b in l]
            mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
            sxy = sum((a - mx) * (b - my) for a, b in l)
            sxx = sum((a - mx) ** 2 for a in xs)
            syy = sum((b - my) ** 2 for b in ys)
            r = sxy / math.sqrt(sxx * syy) if sxx > 0 and syy > 0 else 0.0
            haut = [a for a, b in l if b >= 8.5]
            bas = [a for a, b in l if b < 8.5]
            crit.append({"critere": k, "n": len(l), "correlation": round(r, 2), "moyenne": round(mx, 2),
                         "ecart_aimes": round(sum(haut) / len(haut) - sum(bas) / len(bas), 2) if haut and bas else None})
        crit.sort(key=lambda x: -x["correlation"])
        roles = {}
        rs = {x["critere"]: x["correlation"] for x in crit}
        for role, ks in ROLE_CRITERES.items():
            v = [rs[k] for k in ks if k in rs]
            if v:
                roles[role] = round(min(1.4, max(0.6, 0.6 + 0.8 * max(0.0, max(v)))), 2)
        return {"criteres": crit, "roles": roles}

    def _support(self, m, cle=None):
        """Sur combien de choses solides repose une prédiction : réalisateur connu, personnes vues souvent, types bien
        connus, amis qui l'ont noté, films proches. (La note n'en dépend pas : c'est l'indice de fiabilité.)"""
        tr = traits(m, self.prix.get(cle, ()), self.noms.get(cle, ()))
        conf_real, n_pers = 0.0, 0
        for fam, i, w in tr:
            j = self.feat.get((fam, i))
            if j is None:
                continue
            W = self._W[j]
            if fam == "real":
                conf_real = max(conf_real, W / (W + self.lam[j]))
            elif fam in PERSONNES and fam != "pers" and self.stat[j][0] >= 2:
                n_pers += 1
        tw = 0.0
        fams = {}
        for t in types_film(m, self.themes_ok):
            e = self.S.get(t)
            if e is not None:
                fams[t[0]] = max(fams.get(t[0], 0.0), TYPES[t[0]][0] * e[5])
        tw = sum(fams.values())
        n_amis = sum(1 for a, e in self.amis_k.items() if cle in e["notes"] and cle != a) if cle else 0
        vois = self._voisins(tr, cle if cle in self.idx else None)
        ms = sum(s_ for _, s_ in vois)
        est = base_publique(m) is None
        return (1.5 * conf_real + 0.3 * min(5, n_pers) + 0.4 * min(3.0, tw) + 0.5 * min(4, n_amis) + min(1.0, ms / 15.0) - (1.5 if est else 0.0),
                {"realisateur": round(conf_real, 2), "personnes": n_pers, "types": round(tw, 1), "amis": n_amis, "proches": round(ms, 1), "estime": est})

    def fiabilite(self, m, cle=None):
        """« élevée / moyenne / faible » et l'écart moyen observé sur tes films au même niveau de fiabilité."""
        cal = getattr(self, "_cal_fiab", None)
        if cal is None:
            pts = []
            pas = max(1, self.n // 400)
            for k in range(0, self.n, pas):
                c, _, mm = self.films[k]
                pts.append((self._support(mm, c)[0], abs(self.loo[c] - self.y[k])))
            pts.sort()
            t1, t2 = len(pts) // 3, 2 * len(pts) // 3
            moy = lambda l: round(sum(e for _, e in l) / len(l), 2) if l else None
            cal = self._cal_fiab = (pts[t1][0] if pts else 0, pts[t2][0] if pts else 0, moy(pts[:t1]), moy(pts[t1:t2]), moy(pts[t2:]))
        sc, det = self._support(m, cle)
        niv = "elevee" if sc >= cal[1] else "moyenne" if sc >= cal[0] else "faible"
        err = {"elevee": cal[4], "moyenne": cal[3], "faible": cal[2]}[niv]
        return {"niveau": niv, "erreur": err, "score": round(sc, 2), **det}

    def erreurs_par_type(self, nb=14):
        """Où l'algorithme se trompe le plus (prédit sans la note du film) : genre, sous-genre, époque."""
        acc = {}
        for k, c in enumerate(self.cles):
            e = self.loo[c] - self.y[k]
            for t in self.ty[k]:
                if t[0] in ("genre", "motcle", "genre*decennie", "cinephile", "notoriete"):
                    a = acc.setdefault(t, [0.0, 0])
                    a[0] += e
                    a[1] += 1
        l = [{"famille": t[0], "id": t[1], "ecart": round(s_ / n, 2), "n": n} for t, (s_, n) in acc.items() if n >= 5]
        l.sort(key=lambda x: -abs(x["ecart"]) * math.sqrt(x["n"]))
        return l[:nb]

    def _appliquer_coefs(self):
        self.cf = [self.coefs.get(fam, 1.0) for fam in self.fam_de]

    def _ligne(self, c, m, creer=False, tr=None):
        """[(colonne, valeur)] d'un film : ses personnes, sa saga, ses prix, et l'écart IMDb − Letterboxd (affinité)."""
        l = []
        for fam, i, w in (tr if tr is not None else self.tr[c]):
            if fam not in LAMBDA:
                continue                        # genres, thèmes, époques : dans « ce type de film »
            k = (fam, i)
            j = self.feat.get(k)
            if j is None:
                if not creer:
                    continue
                j = self.feat[k] = len(self.feat)
                self.lam.append(LAMBDA[fam])
            l.append((j, w))
        for nom in (self.conseils.get(c) or [])[:4]:            # qui te l'a conseillé : appris sur tes films conseillés
            k = ("conseil", str(nom))
            j = self.feat.get(k)
            if j is None:
                if not creer:
                    continue
                j = self.feat[k] = len(self.feat)
                self.lam.append(LAMBDA["conseil"])
            l.append((j, 1.0))
        ir, lb, _ = notes_publiques(m)
        if ir is not None and lb is not None and abs(ir - lb) > 0.05:
            d = (ir - lb) / 2                   # > 0 : pencher vers IMDb monte la base
            for s_ in segments_affinite(m):
                k = ("aff", s_)
                j = self.feat.get(k)
                if j is None:
                    if not creer:
                        continue
                    j = self.feat[k] = len(self.feat)
                    self.lam.append(LAMBDA["aff"])
                l.append((j, d))
        return l

    def _appliquer_mult(self):
        for j, fam in enumerate(self.fam_de):
            self.lam[j] = LAMBDA.get(fam, 5) * self.mult.get(GROUPE_DE.get(fam), 1.0)

    def _descente(self, lignes, r, garder, depart=None, passes=18, cols=None):
        """Ridge pondérée par descente de coordonnées : les effets de « cols » ajustés ensemble (les autres restent fixes).
        Une personne étoilée part de son bonus d'étoiles (et ne descend pas sous le minimum garanti)."""
        p = len(self.feat)
        g = set(garder)
        beta = list(depart) if depart else [0.0] * p
        e = [0.0] * self.n
        for i in garder:
            e[i] = r[i] - sum(beta[j] * x for j, x in lignes[i])
        cols = range(p) if cols is None else cols
        W = {}
        for j in cols:
            W[j] = sum(self.poids[i] * x * x for i, x in self.cols[j] if i in g)
        for _ in range(passes):
            dmax = 0.0
            for j in cols:
                if not W[j]:
                    continue
                num = 0.0
                col = self.cols[j]
                for i, x in col:
                    if i in g:
                        num += self.poids[i] * x * (e[i] + x * beta[j])
                lam = LAMBDA_ETOILE if self.plancher[j] is not None else self.lam[j]
                nb = self.cf[j] * (num + lam * self.prior[j]) / (W[j] + lam)
                if self.plancher[j] is not None:
                    nb = max(nb, self.plancher[j])
                d = nb - beta[j]
                if d:
                    for i, x in col:
                        if i in g:
                            e[i] -= x * d
                    beta[j] = nb
                    dmax = max(dmax, abs(d))
            if dmax < 2e-4:
                break
        return beta

    def _index_proches(self):
        N = {}
        for c in self.cles:
            for fam, i, w in self.tr[c]:
                if fam in FAM_KNN:
                    N[(fam, i)] = N.get((fam, i), 0) + 1
        self.idf = {k: FAM_KNN[k[0]] * math.log(1 + self.n / v) for k, v in N.items() if v <= max(25, 0.25 * self.n)}
        self.post = {}
        for c in self.cles:
            for fam, i, w in self.tr[c]:
                if (fam, i) in self.idf:
                    self.post.setdefault((fam, i), []).append((c, w))
        df = {}
        for c, _, m in self.films:
            for w in set(m.get("sy") or []):
                df[w] = df.get(w, 0) + 1
        self.idf_sy = {w: math.log(1 + self.n / d) for w, d in df.items() if 2 <= d <= max(8, 0.08 * self.n)}
        self.post_sy = {}
        for c, _, m in self.films:
            for w in set(m.get("sy") or []):
                if w in self.idf_sy:
                    self.post_sy.setdefault(w, []).append(c)
        self.rec_de = {c: self._recos_de(c, m) for c, _, m in self.films}
        self.rec_vers = {}
        for c in self.cles:
            for x, w in self.rec_de[c]:
                self.rec_vers.setdefault(x, []).append((c, w))

    def _recos_de(self, cle, m):
        ty = "t:" if cle and cle.startswith("t:") else "m:"
        l = [(ty + str(i), 1.0) for i in (m.get("rec") or [])[:20]] + [(ty + str(i), 0.6) for i in (m.get("sim") or [])[:12]]
        l += list(self.recos_ext.get(cle, ()))
        vus, res = set(), []
        for c, w in l:
            if c != cle and c not in vus:
                vus.add(c)
                res.append((c, w))
        return res

    def _amis_stats(self):
        """Pour chaque ami : à quel point son avis prédit le tien, globalement et genre par genre."""
        res = {}
        for a, e in self.amis.items():
            nts = e.get("notes") or {}
            com = [(c, nts[c]) for c in self.cles if c in nts]
            if len(com) < 5:
                continue
            moy = sum(nts.values()) / len(nts)
            sgg = sum((f - moy) ** 2 for _, f in com)
            sgr = sum((f - moy) * self.rbrut[c] for c, f in com)
            par_g = {}
            for c, f in com:
                for g in (self.metas[c].get("g") or [])[:4]:
                    x = par_g.setdefault(str(g), [0.0, 0.0, 0])
                    x[0] += (f - moy) ** 2
                    x[1] += (f - moy) * self.rbrut[c]
                    x[2] += 1
            res[a] = {"moy": moy, "sgg": sgg, "sgr": sgr, "n": len(com), "nom": e.get("nom") or a, "notes": nts, "genres": par_g}
        return res

    def _gouts_suivis(self):
        """v50 : ce que tes amis et les gens que tu suis sur Letterboxd pensent d'un TYPE de film (genre, genre × décennie,
        thème), même pour des films qu'ils n'ont pas notés là où tu regardes. Chacun compte selon son accord avec toi
        (mesuré sur les films que vous avez vus tous les deux) : quelqu'un qui pense comme toi et adore la SF des années
        80 fait monter la SF des années 80. Ceux qui ne te ressemblent pas ne comptent pas."""
        acc = {}
        for a, e in self.amis_k.items():
            k = e["sgr"] / (e["sgg"] + 8.0)
            if k <= 0.05:
                continue
            k = min(k, 1.0) * e["n"] / (e["n"] + 15.0)
            moy = e["moy"]
            for c, f in e["notes"].items():
                m = self.metas.get(c) or self.metas_ext.get(c)
                if not m:
                    continue
                dev = f - moy
                for t in _types_gout(m, self.themes_ok):
                    x = acc.get(t)
                    if x is None:
                        x = acc[t] = [0.0, 0.0, 0, set()]
                    x[0] += k * dev
                    x[1] += k
                    x[2] += 1
                    x[3].add(a)
        res = {}
        for t, (sd, sk, n, qui) in acc.items():
            if n >= SUIVIS_MINI:
                res[t] = (sd / (sk + SUIVIS_K), n, len(qui))
        return res

    def _suivis(self, m, detail=False):
        """Le petit coup de pouce (ou de frein) des goûts de tes suivis pour ce type de film, plafonné."""
        if not self.gouts_suivis:
            return (0.0, []) if detail else 0.0
        parts = [(t,) + self.gouts_suivis[t] for t in _types_gout(m, self.themes_ok) if t in self.gouts_suivis]
        if not parts:
            return (0.0, []) if detail else 0.0
        poids = [SUIVIS_POIDS.get(t[0], 1.0) * n / (n + 10.0) for t, v, n, q in parts]
        v = sum(w * p[1] for w, p in zip(poids, parts)) / (sum(poids) + 0.5)
        v = max(-SUIVIS_PLAFOND, min(SUIVIS_PLAFOND, SUIVIS_FORCE * v)) * self.importance.get("amis", 1.0)
        if not detail:
            return v
        parts.sort(key=lambda p: -abs(p[1]) * p[2])
        return v, [{"famille": t[0], "id": t[1], "ecart": round(e, 2), "n": n, "qui": q} for t, e, n, q in parts[:8]]

    def _priorites(self, m, cle=None, detail=False):
        """v50 : ce que tu as choisi de privilégier (Réglages › Tes notes) et tes envies du moment (« Je cherche des films
        dans ce genre » sur une fiche). Ce n'est pas appris : c'est un coup de pouce, plafonné, que tu règles toi-même."""
        P, lignes = self.priorites, []
        F = max(0.2, min(2.0, float(P.get("force") or 5) / 5.0)) * PRIO_UNITE
        if P:
            notor = notoriete(m)
            pub = base_publique(m)
            if P.get("originalite"):
                mcs = [str(k) for k in (m.get("mc") or [])[:40] if self.themes_ok is None or str(k) in self.themes_ok]
                rares = sum(1 for k in mcs if self._freq_mc().get(k, 0) <= 1) / len(mcs) if mcs else 0.3
                o = 0.55 * rares + 0.45 * {"confidentiel": 1.0, "peu_connu": 0.7, "connu": 0.25}.get(notor, 0.0)
                if o > 0.3:
                    lignes.append(("originalite", "Originalité", 2.2 * F * (o - 0.3)))
            if P.get("pepites") and notor in ("confidentiel", "peu_connu") and pub is not None and pub >= 7.0:
                lignes.append(("pepites", "Pépite peu connue", F * (1.0 + min(1.0, pub - 7.0))))
            an = m.get("a")
            if P.get("classiques") and an and an < 1980:
                lignes.append(("classiques", "Classique (avant 1980)", 2 * F))
            if P.get("recents") and an and an >= time.localtime().tm_year - 2:
                lignes.append(("recents", "Récent", 2 * F))
            if P.get("courts") and m.get("ty", "m") == "m" and 0 < (m.get("r") or 0) <= 100:
                lignes.append(("courts", "Moins de 1 h 40", 2 * F))
            if an and str(an // 10 * 10) in {str(x) for x in P.get("decennies") or []}:
                lignes.append(("decennies", f"Années {str(an // 10 * 10)[2:]}", 2 * F))
            choix = {str(x) for x in P.get("themes") or []}
            if choix:
                eux = {"g:" + str(g) for g in (m.get("g") or [])} | {"k:" + str(k) for k in (m.get("mc") or [])}
                n = len(choix & eux)
                if n:
                    lignes.append(("themes", "Thème choisi" if n == 1 else f"{n} thèmes choisis", 2 * F * min(1.5, 1 + 0.5 * (n - 1))))
        tot = sum(v for _, _, v in lignes)
        plafond = PRIO_PLAFOND * F / PRIO_UNITE
        if tot > plafond:
            lignes = [(k, l, v * plafond / tot) for k, l, v in lignes]
            tot = plafond
        # envies du moment : ressemblance avec les films marqués « je cherche des films dans ce genre »
        meilleur, quoi = 0.0, None
        for e in self.envies:
            if cle and e.get("cle") == cle:
                continue
            sim = _ressemblance(m, e, self.themes_ok)
            if sim > meilleur:
                meilleur, quoi = sim, e
        if meilleur >= 0.25:
            v = ENVIE_MAX * min(1.0, (meilleur - 0.15) / 0.6)
            lignes.append(("envie", f"Tu cherches des films comme « {quoi.get('t') or 'ce film'} »", v))
            tot += v
        if not detail:
            return tot
        return tot, [{"id": k, "lib": l, "c": round(v, 3)} for k, l, v in lignes if abs(v) >= 0.005]

    def _freq_mc(self):
        f = getattr(self, "_fmc", None)
        if f is None:
            f = self._fmc = {}
            for _, _, m in self.films:
                for k in (m.get("mc") or [])[:40]:
                    f[str(k)] = f.get(str(k), 0) + 1
        return f

    def _voisins(self, tr, exclure=None, k=20):
        sim = {}
        for fam, i, w in tr:
            idf = self.idf.get((fam, i))
            if idf:
                for c, w2 in self.post.get((fam, i), ()):
                    if c != exclure:
                        sim[c] = sim.get(c, 0.0) + idf * min(w, w2)
        return sorted(sim.items(), key=lambda x: -x[1])[:k]

    def _voisins_sy(self, mots, exclure=None, k=15):
        sim = {}
        for w in set(mots or ()):
            idf = self.idf_sy.get(w)
            if idf:
                for c in self.post_sy.get(w, ()):
                    if c != exclure:
                        sim[c] = sim.get(c, 0.0) + idf
        return sorted(((c, s) for c, s in sim.items() if s >= 4.0), key=lambda x: -x[1])[:k]

    def _amis_parts(self, cle, m, exclure=None):
        parts = []
        genres = [str(g) for g in (m.get("g") or [])[:4]]
        for a, e in self.amis_k.items():
            f = e["notes"].get(cle)
            if f is None:
                continue
            gdev = f - e["moy"]
            sgg, sgr, n = e["sgg"], e["sgr"], e["n"]
            ex = exclure if exclure in e["notes"] and exclure in self.rbrut else None
            if ex:
                g0 = e["notes"][ex] - e["moy"]
                sgg, sgr, n = sgg - g0 * g0, sgr - g0 * self.rbrut[ex], n - 1
            if n < 5:
                continue
            k_glob = sgr / (sgg + 8.0)
            # accord genre par genre, tiré vers l'accord global quand il y a peu de films en commun
            ks = []
            for g in genres:
                x = e["genres"].get(g)
                if x:
                    sg, sr = x[0], x[1]
                    if ex and g in [str(v) for v in (self.metas[ex].get("g") or [])]:
                        g0 = e["notes"][ex] - e["moy"]
                        sg, sr = sg - g0 * g0, sr - g0 * self.rbrut[ex]
                    ks.append((sr + 8.0 * k_glob) / (sg + 8.0 + 1e-9) if sg + 8.0 > 0 else k_glob)
            kk = sum(ks) / len(ks) if ks else k_glob
            parts.append((a, f, kk * gdev, n / (n + 10.0), kk))
        return parts

    def _signaux2(self, cle, m, exclure=None, detail=False, tr=None):
        tr = tr if tr is not None else (self.tr.get(cle) or traits(m, self.prix.get(cle, ()), self.noms.get(cle, ())))
        vois = self._voisins(tr, exclure)
        ms = sum(s for _, s in vois)
        knn = sum(s * self.res1[c] for c, s in vois) / (ms + 4.0) if vois else 0.0
        vsy = self._voisins_sy(m.get("sy"), exclure)
        msy = sum(s for _, s in vsy)
        syn = sum(s * self.res1[c] for c, s in vsy) / (msy + 8.0) if vsy else 0.0
        vers = [(c, w) for c, w in self.rec_vers.get(cle, ()) if c != exclure]
        de = [(c, w) for c, w in (self.rec_de.get(cle) if cle in self.rec_de else self._recos_de(cle, m)) if c != exclure and c in self.res1]
        rv = sum(w * self.res1[c] for c, w in vers) / (sum(w for _, w in vers) + 3.0) if vers else 0.0
        rd = sum(w * self.res1[c] for c, w in de) / (sum(w for _, w in de) + 3.0) if de else 0.0
        am = self._amis_parts(cle, m, exclure) if self.amis_k and cle else []
        # plusieurs amis fiables qui vont dans le même sens comptent plus qu'un seul (et un ami avec beaucoup de notes
        # communes et d'accord avec toi pèse plus : cf grandit avec les films communs, v avec l'accord)
        scf = sum(cf for _, _, _, cf, _ in am)
        sa = sum(v * cf for _, _, v, cf, _ in am) / max(1.0, scf) ** 0.5 if am else 0.0
        # ressemble à tes coups de cœur : la part de 9+ (ou de coups de cœur) parmi les films les plus proches
        hi = sum(s for c, s in vois if self.note_de.get(c, 0) >= 9 or self.coeurs.get(c))
        cc = (hi / (ms + 4.0) - self.part9) if vois else 0.0
        x = [knn, syn, rv, rd, sa, cc]
        if detail:
            return x, vois, vsy, vers, de, am
        return x

    GENRES_IA = [18, 35, 28, 53, 27, 878, 10749, 80, 99, 16, 12, 14, 9648, 10752, 36, 10402, 37]

    def proba_coeur(self, p):
        b = round(p * 2) / 2
        tot, nc = 0, 0.0
        for d in (-0.5, 0.0, 0.5):                         # lissage sur les cases voisines
            e = self.coeur_bins.get(b + d)
            if e:
                w = 2 if d == 0 else 1
                tot += w * e[1]
                nc += w * e[0]
        return (nc + 2 * self.taux_coeur) / (tot + 2) if tot or self.n else self.taux_coeur

    # -------------------------------------------------------------- prédire
    def _entree_ia(self, m, base, comps=None, x2=None, estime=False):
        """Ce que voient les arbres : la fiche, et tes goûts déjà calculés (sans la note du film lui-même)."""
        ir, lb, vt = notes_publiques(m)
        g = set(m.get("g") or [])
        a, b, reel, reste = comps or (0.0, 0.0, 0.0, 0.0)
        eq = m.get("eq") or {}
        ids = [str(i) for i in list((m.get("re") or [])[:3]) + list((m.get("ca") or [])[:6]) + [x for r in ROLES for x in (eq.get(r) or [])[:2]]]
        et = max([self.etoiles.get(i, -1) for i in ids] or [-1])
        return [base, ir or 0.0, lb or 0.0, (ir - lb) if ir and lb else 0.0, math.log10(1 + (m.get("iv") or m.get("nv") or 0)),
                (m.get("r") or 0) / 60.0, ((m.get("a") or 2005) - 2005) / 20.0, 1.0 if m.get("ty") == "t" else 0.0,
                1.0 if estime else 0.0, a, b, reel, reste, float(et), 1.0 if m.get("col") else 0.0] \
            + list((x2 or [0.0] * 5)[:5]) + [1.0 if x in g else 0.0 for x in self.GENRES_IA]

    @staticmethod
    def _borne(v):
        return min(10.0, max(0.5, v))

    def exporter_ia(self):
        if not self.ia_info or self.ia_info.get("recue"):
            return None
        return dict(self.ia_info, arbres=self.arbres, seuils=self.seuils, mult=self.mult, coefs=self.coefs)

    def _etoiles_extra(self, tr):
        """Les personnes étoilées que tu n'as encore vues dans aucun film : leur bonus d'étoiles, tel quel."""
        ex = {}
        for fam, i, w in tr:
            if fam == "pers" and i in self.etoiles and ("pers", i) not in self.feat:
                ex[i] = self.coefs.get("pers", 1.0) * self.mu_etoile.get(self.etoiles[i], 0.0)
        return ex

    def predire(self, m, detail=False, cle=None):
        cle = cle or m.get("k")
        base, src = self._depart(m)
        if not self.beta:
            p = self._borne(base + self._priorites(m, cle))
            return {"pred": round(p, 1), "base": round(base, 1), "pourquoi": []} if detail else round(p, 1)
        tr = traits(m, self.prix.get(cle, ()), self.noms.get(cle, ()))
        l = self._ligne(cle, m, tr=tr)
        extra = self._etoiles_extra(tr)
        ty = types_film(m, self.themes_ok)
        etir = self.pente * (base - self.m_b)
        dec = self._decalage(ty, self.S, self.g) * getattr(self, "imp_type", 1.0)
        reel, reste, caps = self._somme(l, self.beta, extra, detail=True)
        ex = cle if cle in self.idx else None
        x2, vois, vsy, vers, de, am = self._signaux2(cle, m, exclure=ex, detail=True, tr=tr)
        s2 = [w * x * f for w, x, f in zip(self.w2, x2, getattr(self, "imp_s2", [1.0] * 6))]
        ia = 0.0
        if self.arbres:
            z = self._entree_ia(m, base, (etir, dec, reel, reste), x2, src is not None)
            ia = self.pas * sum(_valeur(a, _ranger(z, self.seuils)) for a in self.arbres)
        somme = base + etir + dec + reel + reste + sum(s2) + ia
        p0 = self._borne(self._mapper(somme))
        # v50 : les goûts de tes suivis pour ce type de film, puis tes priorités et tes envies (après coup : ils déplacent
        # la note sans fausser ce qui a été appris)
        suiv = self._suivis(m)
        prio = self._priorites(m, cle)
        p = self._borne(p0 + suiv + prio)
        if not detail:
            return round(p, 1)
        res = self._expliquer(m, cle, p0, base, src, ty, etir, l, caps, extra, s2, vois, vsy, vers, de, am, ia, somme)
        if suiv or prio:
            res = dict(res, pred=round(p, 1))
            lig = list(res.get("pourquoi") or [])
            if abs(suiv) >= 0.01:
                v, parts = self._suivis(m, detail=True)
                lig.append({"famille": "suivis", "id": "", "c": round(v, 3), "types": parts})
            if abs(prio) >= 0.01:
                v, parts = self._priorites(m, cle, detail=True)
                lig.append({"famille": "priorites", "id": "", "c": round(v, 3), "parts": parts})
            res["pourquoi"] = lig
            res["total"] = round(res.get("total", p0) + suiv + prio, 2)
        return res

    def _expliquer(self, m, cle, p, base, src, ty, etir, l, caps, extra, s2, vois, vsy, vers, de, am, ia, somme):
        inv = getattr(self, "_inv", None)
        if inv is None:
            inv = self._inv = {j: k for k, j in self.feat.items()}
        lignes = []
        # ce type de film
        dec, parts, w_glob, g = self._decalage(ty, self.S, self.g, detail=True)
        it = getattr(self, "imp_type", 1.0)
        dec *= it
        if abs(dec) >= 0.01:
            lignes.append({"famille": "type", "id": "", "c": round(dec, 3), "types": parts[:14], "poids_global": w_glob, "global": g,
                           "ta_moy": round(self.mu, 2), "pub_moy": round(self.m_b, 2), "importance": it})
        if abs(etir) >= 0.01:
            lignes.append({"famille": "facon", "id": "etirement", "c": round(etir, 3), "pente": round(1 + self.pente, 2), "public": round(base, 2),
                           "pub_moy": round(self.m_b, 2), "exemples": [[v, round(v + self.pente * (v - self.m_b), 1)] for v in (6.0, 7.0, 8.0, 8.5)]})
        aff = 0.0
        pers = {}
        for j, x in l:
            fam, i = inv[j]
            c = self.beta[j] * x * self.imp_fam.get(fam, 1.0)
            if fam == "aff":
                aff += c
                continue
            n, my, mb = self.stat[j]
            W = self._W[j]
            lam = LAMBDA_ETOILE if self.plancher[j] is not None else self.lam[j]
            d = {"famille": fam, "id": i, "c": round(c, 3), "n": n, "ta_moy": round(my, 2), "pub_moy": round(mb, 2),
                 "ecart": round(my - mb, 2), "confiance": round(W / (W + lam), 2), "effet": round(self.beta[j], 3), "poids": round(x, 2)}
            if fam in COEF0:
                d["coef"] = round(self.coefs[fam], 2)
            if self.imp_fam.get(fam, 1.0) != 1.0:
                d["importance"] = self.imp_fam[fam]
            if fam == "pers" and i in self.etoiles:
                d.update(etoiles=self.etoiles[i], depart=self.mu_etoile[self.etoiles[i]], minimum=ETOILES_MIN[self.etoiles[i]])
            if fam in PERSONNES:
                e = pers.setdefault(i, {"famille": fam, "id": i, "c": 0.0, "roles": [], "parts": []})
                e["parts"].append(d)
                if fam != "pers" and fam not in e["roles"]:
                    e["roles"].append(fam)
                if e["famille"] == "pers" and fam != "pers":
                    e["famille"] = fam
                if fam == "real":
                    e["famille"] = "real"
            elif abs(c) >= 0.005:
                lignes.append(d)
        for i, v in extra.items():
            pers[i] = {"famille": "pers", "id": i, "c": 0.0, "roles": [], "parts": [{"famille": "pers", "id": i, "c": round(v, 3), "n": 0,
                       "etoiles": self.etoiles[i], "depart": self.mu_etoile[self.etoiles[i]], "minimum": ETOILES_MIN[self.etoiles[i]], "coef": round(self.coefs.get("pers", 1), 2)}]}
        for i, e in pers.items():
            brut, v = caps.get(i, (0.0, 0.0))
            if abs(v) < 0.005:
                continue
            principal = max(e["parts"], key=lambda d: d["n"])
            x = {"famille": e["famille"], "id": i, "c": round(v, 3), "roles": e["roles"], "n": principal["n"], "parts": e["parts"]}
            for k in ("ta_moy", "pub_moy", "ecart", "confiance"):
                if k in principal:
                    x[k] = principal[k]
            if i in self.etoiles:
                x["etoiles"] = self.etoiles[i]
            if i in self.etoiles and v == ETOILES_MIN[self.etoiles[i]] and brut < v:
                x.update(minimum_etoiles=v, brut=round(brut, 2))
            elif abs(brut - v) >= 0.02:
                x.update(plafond=PLAFOND_REAL if e["famille"] == "real" else PLAFOND_IMAGE if e["famille"] == "image" else PLAFOND_PERS, brut=round(brut, 2))
            lignes.append(x)
        if abs(aff) >= 0.01:
            ir, lb, _ = notes_publiques(m)
            lignes.append({"famille": "affinite", "id": "imdb" if aff * ((ir or 0) - (lb or 0)) > 0 else "lb", "c": round(aff, 3)})
        noms = ["semblables", "synopsis", "reco_vers", "reco_de", "amis", "coeurs"]
        for k, c in enumerate(s2):
            if abs(c) < 0.01:
                continue
            nom = noms[k]
            d = {"famille": nom, "id": "", "c": round(c, 3)}
            if nom == "semblables":
                d["films"] = [v[0] for v in vois[:4]]
            elif nom == "coeurs":
                d["films"] = [c_ for c_, _ in vois if self.note_de.get(c_, 0) >= 9 or self.coeurs.get(c_)][:4]
            elif nom == "synopsis":
                d["films"] = [v[0] for v in vsy[:3]]
            elif nom in ("reco_vers", "reco_de"):
                src_ = vers if nom == "reco_vers" else de
                d["films"] = [v[0] for v in sorted(src_, key=lambda t: -abs(self.res1.get(t[0], 0)))[:3]]
            elif nom == "amis":
                tot = sum(abs(v) * cf for _, _, v, cf, _ in am) or 1
                for a, f, v, cf, kk in sorted(am, key=lambda t: -abs(t[2]) * t[3])[:4]:
                    lignes.append({"famille": "ami", "id": a, "nom": self.amis_k[a]["nom"], "note": f, "c": round(c * abs(v) * cf / tot, 3),
                                   "accord": round(kk, 2), "n": self.amis_k[a]["n"], "moy": round(self.amis_k[a]["moy"], 2)})
                continue
            lignes.append(d)
        if abs(ia) >= 0.01:
            lignes.append({"famille": "ia", "id": "", "c": round(ia, 3)})
        rep = self._borne(self._mapper(somme)) - self._borne(somme)
        if abs(rep) >= 0.01:
            lignes.append({"famille": "repartition", "id": "", "c": round(rep, 3), "somme": round(somme, 2), "ta_moy": round(self.mu, 2),
                           "contraste": self.contraste, "haut": list(HAUT_ETIRE)})
        lignes = [d for d in lignes if abs(d["c"]) >= 0.02]
        lignes.sort(key=lambda d: -abs(d["c"]))
        ir, lb, vt = notes_publiques(m)
        return {"pred": round(p, 1), "base": round(base, 2), "imdb": ir, "lb": round(lb / 2, 2) if lb else None, "tmdb": vt,
                "estime": src is not None, "sources": (src or [])[:8], "pourquoi": lignes[:26], "fiabilite": self.fiabilite(m, cle) if self.loo else None,
                "total": round(base + sum(d["c"] for d in lignes), 2), "coeur": round(self.proba_coeur(p), 2), "ia": bool(self.arbres)}

    def _facon(self):
        if not self.beta:
            return None
        return {"ta_moy": round(self.mu, 2), "pub_moy": round(self.m_b, 2), "pente": round(1 + self.pente, 2), "global": round(self.g, 2)}

    def types_marquants(self, nb=12):
        """Les types de film où ton écart au public est le plus net (au moins 5 films)."""
        l = []
        for t, e in self.S.items():
            if e[2] >= 5 and t[0] in ("genre", "motcle", "genre*decennie", "motcle*decennie", "genre*niveau", "notoriete"):
                d = e[0] / e[1]
                l.append({"famille": t[0], "id": t[1], "ecart": round(d, 2), "n": e[2], "ta_moy": round(e[3] / e[1], 2), "pub_moy": round(e[4] / e[1], 2),
                          "force": abs(d) * e[2] / (e[2] + TYPES[t[0]][1])})
        l.sort(key=lambda x: -x["force"])
        return l[:nb]

    def personnes_aimees(self, mini=3, nb=40):
        l = []
        for (fam, i), j in self.feat.items():
            if fam in PERSONNES and fam != "pers" and self.stat[j][0] >= mini:
                n, my, mb = self.stat[j]
                score = self.beta[j] if self.beta[j] > 0 else ((my - mb) * n / (n + 3) if my - mb > 0.3 else 0)
                if score > 0:
                    l.append((score, (fam, i), n))
        return sorted(l, reverse=True)[:nb]

    def recos_aimees(self, seuil=8.0):
        res = {}
        for c, n, _ in self.films:
            if n >= seuil:
                for x, w in self.rec_de.get(c, ()):
                    if x not in self.note_de:
                        res[x] = res.get(x, 0.0) + w * (n - seuil + 1)
        return res

    def resume(self):
        if getattr(self, "_resume", None) is not None:
            return self._resume
        self._resume = self._resume_calc()
        return self._resume

    def _resume_calc(self):
        poids = {}
        if self.beta:
            inv = {j: k for k, j in self.feat.items()}
            for j, col in enumerate(self.cols):
                fam = inv[j][0]
                poids[fam] = poids.get(fam, 0.0) + sum(abs(self.beta[j] * x) for _, x in col)
            poids["type"] = sum(abs(self._decalage(self.ty[i], self.S, self.g)) for i in range(self.n))
            poids["facon"] = sum(abs(self.pente * x) for x in self.xb)
            for k, nom in enumerate(["semblables", "synopsis", "reco_vers", "reco_de", "amis", "coeurs"]):
                poids[nom] = self.w2[k] * self.n * 0.3
            tot = sum(poids.values()) or 1
            poids = {k: round(v / tot, 3) for k, v in poids.items()}
        fin = list(self.loo.values())
        return {"n": self.n, "mae": round(self.mae, 2) if self.mae is not None else None,
                "mae_base": round(self.mae_base, 2) if self.mae_base is not None else None,
                "biais": round(self.biais, 2), "a_demi": self.a_demi, "a_un": self.a_un, "poids": poids,
                "dynamique": {"min": round(min(fin), 1), "max": round(max(fin), 1)} if fin else None,
                "ia": self.ia_info and {k: self.ia_info.get(k) for k in ("t", "n", "tours", "recue", "utile")}, "duree": getattr(self, "duree", None),
                "traits": len(self.feat), "coefs": {k: round(v, 2) for k, v in getattr(self, "coefs", {}).items()},
                "facon": self._facon(), "etoiles": self.mu_etoile, "types": self.types_marquants(),
                "erreurs_types": self.erreurs_par_type() if self.loo else [], "criteres": self.facteurs.get("criteres", [])[:20],
                "coefs_depart": self.facteurs.get("roles", {}),
                "contraste": self.contraste, "haut_etire": list(HAUT_ETIRE), "importance": self.importance,
                "repartition": bool(self.rep), "mae_somme": round(self.mae_somme, 2) if getattr(self, "mae_somme", None) is not None else None}


def evolution(notes, metas, dates, mois=24, noms_traits=None):
    """Tes goûts qui changent : écart (ta note − public) sur les 2 dernières années contre avant, par trait."""
    lim = time.strftime("%Y-%m-%d", time.localtime(time.time() - mois * 30.5 * 86400))
    acc = {}
    for c, n in notes.items():
        m = metas.get(c)
        d = (dates or {}).get(c) or ""
        b = base_publique(m) if m else None
        if not m or b is None or len(d) < 10:
            continue
        r = n - b
        per = "recent" if d >= lim else "avant"
        for fam, i, w in traits(m):
            if fam in ("genre", "pays", "langue", "decennie", "real", "motcle", "acteur", "duree"):
                e = acc.setdefault((fam, i), {"recent": [0.0, 0], "avant": [0.0, 0]})
                e[per][0] += r
                e[per][1] += 1
    res = []
    for (fam, i), e in acc.items():
        a, b = e["avant"], e["recent"]
        if a[1] >= 3 and b[1] >= 3:
            ma, mb = a[0] / (a[1] + 3), b[0] / (b[1] + 3)
            res.append({"famille": fam, "id": i, "avant": round(ma, 2), "recent": round(mb, 2), "delta": round(mb - ma, 2), "n_avant": a[1], "n_recent": b[1]})
    res.sort(key=lambda x: -abs(x["delta"]))
    return res[:30]


if __name__ == "__main__":
    random.seed(1)
    metas, notes = {}, {}
    for i in range(1500):
        real = random.randrange(150)
        g = random.choice([18, 35, 878, 27])
        r = random.randrange(80, 180)
        m = {"k": f"m:{i}", "ir": round(random.uniform(5, 9), 1), "lb": round(random.uniform(2.6, 4.4), 2), "re": [real], "g": [g], "a": random.randrange(1950, 2025),
             "ca": random.sample(range(1000, 1400), 8), "mc": random.sample(range(5000, 5600), 12), "eq": {"image": [real + 3000], "musique": [random.randrange(4000, 4080)]},
             "r": r, "rec": random.sample(range(1500), 10), "sy": random.sample(["reve", "secret", "guerre", "amour", "police", "espace", "famille", "vengeance"], 3)}
        metas[m["k"]] = m
        b = (m["ir"] + m["lb"] * 2) / 2
        bonus = (1.8 if real < 20 else 0) - (0.9 if g == 27 else 0) + ((0.8 if r > 140 else -0.8) if g == 878 else 0) + (0.6 if real % 7 == 0 else 0)
        notes[m["k"]] = max(0.5, min(10, round((b + bonus + random.gauss(0, .6)) * 2) / 2))
    cles = list(notes)
    for lourd in (False, True):
        t = time.time()
        mo = Modele({c: notes[c] for c in cles[:1200]}, metas, lourd=lourd)
        err = [abs(mo.predire(metas[c], cle=c) - notes[c]) for c in cles[1200:]]
        preds = [mo.predire(metas[c], cle=c) for c in cles[1200:]]
        print("lourd" if lourd else "léger", round(time.time() - t, 1), "s — loo", round(mo.mae, 3), "test", round(sum(err) / len(err), 3),
              "base seule", round(mo.mae_base, 3), "— min/max prédits", min(preds), max(preds), "— traits", len(mo.feat))
    d = mo.predire({"k": "m:x", "ir": 7.4, "lb": 3.6, "re": [1], "g": [878], "a": 1995, "r": 160, "eq": {"image": [3001]}}, detail=True)
    print(d["pred"], d["base"], [(x["famille"], x["id"], x["c"]) for x in d["pourquoi"][:8]])
