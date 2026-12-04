"""Note prédite : ce que tu mettrais probablement à un titre que tu n'as pas vu.

Trois étages, tous appris sur TES notes :

1. Une régression ridge sur une cinquantaine de signaux, chacun calculé « sans le film lui-même » :
   - le public (IMDb par paliers, Letterboxd, TMDB, écarts entre eux, notoriété, durée, année, film/série) ;
   - les personnes rôle par rôle et toutes fonctions confondues, les thèmes, genres, décennie, pays, langue, saga,
     sociétés, prix reçus : l'écart moyen entre ta note et ce que le public laissait attendre, sur leurs films ;
   - tes notes détaillées (photo, musique, jeu…) rattachées aux métiers qui en sont responsables ;
   - les films qui se ressemblent (traits communs rares) et les histoires qui se ressemblent (synopsis) ;
   - les recommandations TMDB, IMDb « Plus comme ça » et Letterboxd « Similar » : ce que tu as pensé des films qui
     recommandent celui-ci, et de ceux qu'il recommande ;
   - tes amis (Silencio et Letterboxd), pondérés par votre accord passé.
   Tes notes récentes pèsent plus que les anciennes (tes goûts évoluent), et tes duels affinent les notes égales.
2. Une « IA » : des arbres de décision (gradient boosting) qui apprennent les combinaisons que la régression ne voit
   pas. Entraînée sur le PC tous les 25 films notés ; le téléphone reçoit les arbres par la synchro GitHub.
3. Un calibrage : la prédiction brute est recalée (régression isotone) sur ce que tu mets vraiment, séparément pour les
   films dont on sait beaucoup et ceux dont on sait peu (prudence). Résultat : pas plus de 10 prédits que tu n'en donnes.

Toutes les évaluations sont honnêtes : chaque film est prédit sans sa propre note (« un laissé de côté » exact pour la
régression, validation croisée pour les arbres).
"""
import math
import random
import time

MINI = 10       # titres notés avant de prédire
VERSION_IA = 3  # change si les colonnes changent : des arbres d'une autre version sont ignorés

FAMILLES = {
    "real": (2, 1.5, 3), "scen": (2, 2.0, 4), "acteur": (2, 2.5, 15), "musique": (2, 2.5, 2), "image": (2, 2.5, 2),
    "montage": (2, 3.0, 2), "decors": (2, 3.0, 2), "costumes": (2, 3.0, 2), "son": (2, 3.0, 2), "vfx": (2, 3.0, 2),
    "prod": (2, 3.0, 4), "casting": (2, 3.0, 2), "pers": (2, 2.0, 30),
    "genre": (3, 6.0, 5), "decennie": (3, 6.0, 1), "pays": (3, 6.0, 3), "langue": (3, 6.0, 1), "motcle": (3, 4.0, 40),
    "societe": (3, 4.0, 5), "saga": (1, 1.0, 1), "prix": (2, 3.0, 4), "duree": (4, 8.0, 1), "fmt": (4, 8.0, 1),
}
PERSONNES = {"real", "scen", "acteur", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting", "pers"}
POIDS_ROLE = {"real": 1.0, "scen": .8, "acteur": .7, "musique": .5, "image": .5, "montage": .4, "decors": .3, "costumes": .25,
              "son": .25, "vfx": .25, "prod": .25, "casting": .2}
CRITERES = {"realisation": ("real",), "scenario": ("scen",), "dialogues": ("scen",), "personnages": ("scen", "acteur"),
            "fin": ("scen", "real"), "jeu": ("acteur",), "alchimie": ("acteur",), "image": ("image", "real"),
            "musique": ("musique",), "montage": ("montage", "real"), "decors": ("decors",), "da": ("decors", "real"),
            "costumes": ("costumes",), "son": ("son",), "effets": ("vfx",), "ambiance": ("real", "musique", "image"),
            "tension": ("real", "montage"), "emotion": ("real", "acteur", "musique"), "originalite": ("real", "scen"),
            "humour": ("scen", "acteur"), "suspense": ("real", "scen")}
FAM_KNN = {"real": 3.0, "scen": 2.0, "acteur": 1.4, "musique": 1.2, "image": 1.2, "montage": 1.0, "decors": .8,
           "costumes": .6, "prod": .6, "motcle": 1.0, "saga": 3.0, "societe": .6, "genre": .4, "decennie": .3, "pays": .3, "langue": .3}
DEMI_VIE = 4.0  # années : une note de 4 ans pèse moitié moins qu'une note d'aujourd'hui (jamais moins d'un quart)


def _duree_bin(m):
    r = m.get("r") or 0
    if m.get("ty") == "t" or not r:
        return None
    return "court" if r < 85 else "normal" if r < 115 else "long" if r < 145 else "tres_long"


def traits(m, prix=()):
    """[(famille, id, poids)] d'une fiche compacte."""
    eq = m.get("eq") or {}
    t = []
    reals = m.get("re") or eq.get("real") or eq.get("createur") or []
    roles = [("real", reals)] + [(k, eq.get(k) or []) for k in ("scen", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting")]
    pers = {}
    for fam, ids in roles:
        for i in ids[:FAMILLES[fam][2]]:
            t.append((fam, str(i), 1.0))
            pers[str(i)] = max(pers.get(str(i), 0), POIDS_ROLE[fam])
    for o, i in enumerate((m.get("ca") or [])[:FAMILLES["acteur"][2]]):
        w = 1.0 / (1 + 0.3 * o)
        t.append(("acteur", str(i), w))
        pers[str(i)] = max(pers.get(str(i), 0), POIDS_ROLE["acteur"] * w)
    t += [("pers", i, w) for i, w in pers.items()]
    t += [("genre", str(g), 1.0) for g in (m.get("g") or [])[:5]]
    t += [("pays", p, 1.0) for p in (m.get("p") or [])[:3]]
    t += [("motcle", str(k), 1.0) for k in (m.get("mc") or [])[:40]]
    t += [("societe", str(s), 1.0) for s in (m.get("so") or [])[:5]]
    if m.get("a"):
        t.append(("decennie", str(m["a"] // 10 * 10), 1.0))
    if m.get("l"):
        t.append(("langue", m["l"], 1.0))
    if m.get("col"):
        t.append(("saga", str(m["col"]), 1.0))
    d = _duree_bin(m)
    if d:
        t.append(("duree", d, 1.0))
    if m.get("fmt"):
        t.append(("fmt", str(m["fmt"]), 1.0))
    t += [("prix", p, 1.0) for p in prix]
    vu, res = set(), []
    for f in t:
        if (f[0], f[1]) not in vu:
            vu.add((f[0], f[1]))
            res.append(f)
    return res


def public(m):
    """La note du public sur 10 : IMDb, sinon Letterboxd, sinon TMDB (assez de votes)."""
    if m.get("ir"):
        return float(m["ir"])
    if m.get("lb"):
        return float(m["lb"]) * 2
    if (m.get("nv") or 0) >= 50 and m.get("vt"):
        return float(m["vt"])
    return None


# ------------------------------------------------------------------ algèbre (petites matrices, sans numpy)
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
            if r != c:
                f = M[r][c]
                if f:
                    M[r] = [a - f * b for a, b in zip(M[r], M[c])]
    return [row[n:] for row in M]


def _ridge(X, y, lams, poids=None):
    """Ridge pondérée sur colonnes centrées-réduites ; lambda choisi par « un laissé de côté » exact (pondéré).
    Retourne (beta, lambda, prédictions LOO)."""
    n, p = len(X), len(X[0]) if X else 0
    if not n or not p:
        return [0.0] * p, 0, [0.0] * n
    w = poids or [1.0] * n
    XtX = [[0.0] * p for _ in range(p)]
    Xty = [0.0] * p
    for x, yy, ww in zip(X, y, w):
        for i in range(p):
            xi = x[i]
            if xi:
                Xty[i] += ww * xi * yy
                row = XtX[i]
                wxi = ww * xi
                for j in range(i, p):
                    row[j] += wxi * x[j]
    for i in range(p):
        for j in range(i):
            XtX[i][j] = XtX[j][i]
    meilleur = None
    for lam in lams:
        A = [[XtX[i][j] + (lam if i == j else 0.0) for j in range(p)] for i in range(p)]
        Ai = _inverse(A)
        beta = [sum(Ai[i][j] * Xty[j] for j in range(p)) for i in range(p)]
        loo, err = [], 0.0
        for x, yy, ww in zip(X, y, w):
            nz = [(i, xi) for i, xi in enumerate(x) if xi]
            pred = sum(beta[i] * xi for i, xi in nz)
            h = ww * sum(xi * sum(Ai[i][j] * xj for j, xj in nz) for i, xi in nz)
            r = (yy - pred) / max(1e-6, 1 - h)
            loo.append(yy - r)
            err += ww * r * r
        if meilleur is None or err < meilleur[0]:
            meilleur = (err, beta, lam, loo)
    return meilleur[1], meilleur[2], meilleur[3]


# ------------------------------------------------------------------ arbres de décision (gradient boosting)
def _seuils(colonne, nb=15):
    v = sorted(colonne)
    s = sorted({v[int(len(v) * k / (nb + 1))] for k in range(1, nb + 1)})
    return s


def _ranger(x, seuils):
    """L'indice de « case » de chaque valeur (0..len(seuils))."""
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
        hs = [0.0] * nbins
        hc = [0] * nbins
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
    gauche = [i for i in lignes if Xb[i][f] <= b]
    droite = [i for i in lignes if Xb[i][f] > b]
    return [f, b, _arbre(Xb, g, gauche, prof - 1, colonnes, nbins, min_feuille, lam),
            _arbre(Xb, g, droite, prof - 1, colonnes, nbins, min_feuille, lam)]


def _valeur(arbre, xb):
    while isinstance(arbre, list):
        arbre = arbre[2] if xb[arbre[0]] <= arbre[1] else arbre[3]
    return arbre


def _boosting(Xb, y, tours=120, prof=3, pas=0.06, seed=7):
    """Arbres successifs sur les restes ; chaque arbre voit 70 % des films et 60 % des colonnes."""
    rnd = random.Random(seed)
    n, p = len(Xb), len(Xb[0]) if Xb else 0
    nbins = 1 + max((max(r) for r in Xb), default=0)
    pred = [0.0] * n
    arbres = []
    for _ in range(tours):
        g = [yy - pp for yy, pp in zip(y, pred)]
        lignes = [i for i in range(n) if rnd.random() < 0.7]
        cols = [j for j in range(p) if rnd.random() < 0.6] or list(range(p))
        a = _arbre(Xb, g, lignes, prof, cols, nbins)
        arbres.append(a)
        for i in range(n):
            pred[i] += pas * _valeur(a, Xb[i])
    return arbres


def _appliquer_arbres(arbres, pas, xb):
    return pas * sum(_valeur(a, xb) for a in arbres)


# ------------------------------------------------------------------ calibrage (régression isotone)
def _isotone(paires):
    """[(brut, vrai, poids)] → points (x, y) croissants, lissés par interpolation entre blocs."""
    paires = sorted(paires)
    blocs = []                                   # [somme y·w, somme w, somme x·w]
    for x, y, w in paires:
        blocs.append([y * w, w, x * w])
        while len(blocs) > 1 and blocs[-2][0] / blocs[-2][1] >= blocs[-1][0] / blocs[-1][1]:
            b = blocs.pop()
            blocs[-1] = [blocs[-1][0] + b[0], blocs[-1][1] + b[1], blocs[-1][2] + b[2]]
    return [(b[2] / b[1], b[0] / b[1]) for b in blocs]


def _calibrer(points, x):
    if not points:
        return x
    if x <= points[0][0]:
        return points[0][1]
    if x >= points[-1][0]:
        return points[-1][1]
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        if x0 <= x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0) if x1 > x0 else y1
    return x


class Modele:
    def __init__(self, notes, metas, details=None, amis=None, prix=None, dates=None, duels=None, recos=None, ia=None, lourd=False):
        """notes {clé: note/10} ; metas {clé: fiche (ir, iv, lb, rec, sim, sy)} ; details {clé: {critère: note}} ;
        amis {ami: {"nom", "notes": {clé: note/10}}} ; prix {clé: [codes]} ; dates {clé: "AAAA-MM-JJ"} ;
        duels {clé: force} ; recos {clé: [(clé recommandée, poids)]} (IMDb, Letterboxd) ;
        ia : arbres déjà entraînés (synchro) ; lourd : entraîner les arbres ici (PC)."""
        t0 = time.time()
        self.metas, self.details, self.prix = metas, details or {}, prix or {}
        self.amis, self.recos_ext = amis or {}, recos or {}
        self.films = [(c, float(n), metas[c]) for c, n in notes.items() if n is not None and metas.get(c)]
        self.n = len(self.films)
        self.cles = [c for c, _, _ in self.films]
        self.y = [n for _, n, _ in self.films]
        self.note_de = dict(zip(self.cles, self.y))
        self.mu = sum(self.y) / self.n if self.n else 6.5
        self.tr = {c: traits(m, self.prix.get(c, ())) for c, _, m in self.films}
        self.loo, self.mae, self.mae_base, self.biais, self.a_demi, self.a_un = {}, None, None, 0.0, None, None
        self.arbres, self.pas, self.ia_info, self.cal, self.evid_med = [], 0.06, None, None, 0.0
        self.beta, self.cols = [], []
        if self.n < 3:
            return
        # poids de chaque note : les récentes comptent plus (tes goûts évoluent)
        auj = time.time()
        self.poids = []
        for c in self.cles:
            d = (dates or {}).get(c) or ""
            try:
                age = max(0.0, (auj - time.mktime(time.strptime(d[:10], "%Y-%m-%d"))) / (365.25 * 86400)) if len(d) >= 10 else 3.0
            except ValueError:
                age = 3.0
            self.poids.append(max(0.25, 0.5 ** (age / DEMI_VIE)))
        # tes duels : deux films notés pareil ne sont pas forcément aimés pareil
        yy = list(self.y)
        if duels:
            for k, c in enumerate(self.cles):
                if c in duels:
                    yy[k] = min(10.0, max(0.5, yy[k] + 0.2 * math.tanh(duels[c])))
        self.y_ap = yy
        # ---- étape 1 : le public seul (pour les « restes » de chaque film)
        NUM = [self._numeriques(m) for _, _, m in self.films]
        p = len(NUM[0])
        self.num_moy = [sum(x[i] for x in NUM) / self.n for i in range(p)]
        self.num_sd = [max(1e-6, math.sqrt(sum((x[i] - self.num_moy[i]) ** 2 for x in NUM) / self.n)) for i in range(p)]
        Z = [[(x[i] - self.num_moy[i]) / self.num_sd[i] for i in range(p)] for x in NUM]
        yc = [v - self.mu for v in yy]
        self.beta_a, _, loo_a = _ridge(Z, yc, [1.0, 5.0, 20.0, 60.0], self.poids)
        self.reste = {c: yc[k] - sum(b * z for b, z in zip(self.beta_a, Z[k])) for k, c in enumerate(self.cles)}
        self.loo_public = {c: self.mu + loo_a[k] for k, c in enumerate(self.cles)}
        wr = dict(zip(self.cles, self.poids))
        self.wr = dict(zip(self.cles, self.poids))
        # tes notes détaillées : moyenne de chaque critère
        self.par_crit = {}
        for c in self.cles:
            for cr, v in (self.details.get(c) or {}).items():
                if cr in CRITERES and isinstance(v, (int, float)) and v > 0:
                    self.par_crit.setdefault(cr, []).append((c, float(v)))
        self.crit_moy = {cr: sum(v for _, v in l) / len(l) for cr, l in self.par_crit.items() if len(l) >= 12}
        self.rec_de = {c: self._recos_de(c, m) for c, _, m in self.films}
        # ---- étape 2 : les statistiques (effets des traits, voisins, recommandations, amis) sur tous tes films
        self.st = self._stats(set(self.cles))
        self.amis_k = self.st["amis"]
        # ---- étape 3 : la régression sur tous les signaux
        self.cols = self._colonnes()
        X = [self._signaux(c, m, self.tr[c], exclure=c) for c, _, m in self.films]
        q = len(self.cols)
        self.x_moy = [sum(x[i] for x in X) / self.n for i in range(q)]
        self.x_sd = [max(1e-6, math.sqrt(sum((x[i] - self.x_moy[i]) ** 2 for x in X) / self.n)) for i in range(q)]
        Zx = [[(x[i] - self.x_moy[i]) / self.x_sd[i] for i in range(q)] for x in X]
        lams = [2.0, 8.0, 25.0, 80.0] if self.n >= 40 else [25.0, 80.0, 200.0]
        self.beta, self.lam, loo = _ridge(Zx, yc, lams, self.poids)
        brut = [self.mu + v for v in loo]
        # ---- étape 4 : les arbres (l'IA)
        self.seuils = [_seuils([z[j] for z in Zx]) for j in range(q)]
        Xb = [_ranger(z, self.seuils) for z in Zx]
        resid = [y - b for y, b in zip(yy, brut)]
        if lourd and self.n >= 60:
            # les arbres apprennent sur des signaux calculés par blocs (5 blocs) : avec des signaux « un laissé de côté »,
            # des arbres sauraient retrouver la note du film lui-même (fuite classique) et se croiraient bons
            ordre = list(range(self.n))
            random.Random(11).shuffle(ordre)
            Xk = [None] * self.n
            for k in range(5):
                bloc = set(ordre[k::5])
                stk = self._stats({self.cles[i] for i in range(self.n) if i not in bloc})
                for i in bloc:
                    c, _, m = self.films[i]
                    Xk[i] = self._signaux(c, m, self.tr[c], st=stk)
            Zk = [[(x[i] - self.x_moy[i]) / self.x_sd[i] for i in range(q)] for x in Xk]
            Xb = [_ranger(z, self.seuils) for z in Zk]
            tours = 160 if self.n >= 300 else 90
            # validation croisée en 3 : des prédictions honnêtes pour le calibrage et la fiabilité
            idx = list(range(self.n))
            random.Random(3).shuffle(idx)
            cv = [0.0] * self.n
            for k in range(3):
                test = set(idx[k::3])
                app = [i for i in range(self.n) if i not in test]
                arb = _boosting([Xb[i] for i in app], [resid[i] for i in app], tours=tours)
                for i in test:
                    cv[i] = _appliquer_arbres(arb, self.pas, Xb[i])
            self.arbres = _boosting(Xb, resid, tours=tours)
            brut = [b + c for b, c in zip(brut, cv)]
            self.ia_info = {"v": VERSION_IA, "t": time.time(), "n": self.n, "tours": tours, "cols": [list(c) for c in self.cols]}
        elif ia and ia.get("v") == VERSION_IA and ia.get("cols") == [list(c) for c in self.cols] and ia.get("arbres"):
            self.arbres, self.seuils = ia["arbres"], ia["seuils"]
            Xb = [_ranger(z, self.seuils) for z in Zx]
            brut = [b + _appliquer_arbres(self.arbres, self.pas, xb) for b, xb in zip(brut, Xb)]
            self.ia_info = {k: ia.get(k) for k in ("v", "t", "n", "tours")}
            self.ia_info["recue"] = True
        # ---- étape 5 : calibrage sur la répartition de tes vraies notes (de ½ à 10), avec prudence
        # Le classement des prédictions brutes est conservé, mais elles sont étalées comme tes vraies notes : si 4 % de
        # tes notes sont des 10, les 4 % de prédictions les plus hautes donnent 10, ni plus ni moins. Un film dont on sait
        # peu de choses est d'abord ramené vers le milieu, d'autant plus que ces films-là sont mal prédits.
        ev = [self._evidence(X[k]) for k in range(self.n)]
        self.evid_med = sorted(ev)[self.n // 2]
        mr = sum(brut) / self.n

        def pente(idx):
            if len(idx) < 15:
                return None
            mx = sum(brut[i] for i in idx) / len(idx)
            my = sum(yy[i] for i in idx) / len(idx)
            vx = sum((brut[i] - mx) ** 2 for i in idx)
            return sum((brut[i] - mx) * (yy[i] - my) for i in idx) / vx if vx > 1e-9 else None
        pb = pente([k for k in range(self.n) if ev[k] <= self.evid_med])
        ph = pente([k for k in range(self.n) if ev[k] > self.evid_med])
        k_bas = min(1.0, max(0.4, pb / ph)) if pb and ph and ph > 0 else 0.8
        self.prud = (mr, k_bas)
        adj = [mr + (brut[k] - mr) * (k_bas if ev[k] <= self.evid_med else 1.0) for k in range(self.n)]
        self.cal = {"R": sorted(adj), "Y": sorted(self.y)}
        fin = [self._borne(self._etaler(a)) for a in adj]
        self.loo = {c: fin[k] for k, c in enumerate(self.cles)}
        ec = [abs(self.loo[c] - n) for c, n, _ in self.films]
        self.mae = sum(ec) / len(ec)
        self.mae_base = sum(abs(self._borne(self.loo_public[c]) - n) for c, n, _ in self.films) / self.n
        self.biais = sum(self.loo[c] - n for c, n, _ in self.films) / self.n
        self.a_demi = sum(1 for e in ec if e <= 0.5) / len(ec)
        self.a_un = sum(1 for e in ec if e <= 1.0) / len(ec)
        self.duree = round(time.time() - t0, 2)

    def _stats(self, garder):
        """Tout ce qui s'apprend des autres films, calculé seulement sur « garder » (pour des signaux honnêtes)."""
        S, W, N = {}, {}, {}
        for c in garder:
            r, pw = self.reste[c], self.wr[c]
            for fam, i, w in self.tr[c]:
                k = (fam, i)
                S[k] = S.get(k, 0.0) + w * pw * r
                W[k] = W.get(k, 0.0) + w * pw
                N[k] = N.get(k, 0) + 1
        CS, CW = {}, {}
        for cr, moy in self.crit_moy.items():
            fams = CRITERES[cr]
            for c, v in self.par_crit[cr]:
                if c not in garder:
                    continue
                for fam, i, w in self.tr.get(c, ()):
                    if fam in fams:
                        k = (cr, fam, i)
                        CS[k] = CS.get(k, 0.0) + w * (v - moy)
                        CW[k] = CW.get(k, 0.0) + w
        n = len(garder)
        idf = {k: FAM_KNN[k[0]] * math.log(1 + n / v) for k, v in N.items() if k[0] in FAM_KNN and v <= max(25, 0.25 * n)}
        post = {}
        for c in garder:
            for fam, i, w in self.tr[c]:
                if (fam, i) in idf:
                    post.setdefault((fam, i), []).append((c, w))
        df = {}
        for c in garder:
            for w in set(self.metas[c].get("sy") or []):
                df[w] = df.get(w, 0) + 1
        idf_sy = {w: math.log(1 + n / d) for w, d in df.items() if 2 <= d <= max(8, 0.08 * n)}
        post_sy = {}
        for c in garder:
            for w in set(self.metas[c].get("sy") or []):
                if w in idf_sy:
                    post_sy.setdefault(w, []).append(c)
        rec_vers = {}
        for c in garder:
            for x, w in self.rec_de.get(c, ()):
                rec_vers.setdefault(x, []).append((c, w))
        amis_k = {}
        for a, e in self.amis.items():
            nts = e.get("notes") or {}
            com = [(c, nts[c]) for c in garder if c in nts]
            if len(com) < 5:
                continue
            moy_a = sum(nts.values()) / len(nts)
            amis_k[a] = {"moy": moy_a, "sgg": sum((f - moy_a) ** 2 for _, f in com), "sgr": sum((f - moy_a) * self.reste[c] for c, f in com),
                         "n": len(com), "nom": e.get("nom") or a, "notes": nts}
        return {"S": S, "W": W, "N": N, "CS": CS, "CW": CW, "idf": idf, "post": post, "idf_sy": idf_sy, "post_sy": post_sy,
                "rec_vers": rec_vers, "amis": amis_k, "garder": garder}

    # -------------------------------------------------------------- les arbres à transmettre (synchro)
    def exporter_ia(self):
        if not self.arbres or not self.ia_info or self.ia_info.get("recue"):
            return None
        return dict(self.ia_info, arbres=self.arbres, seuils=self.seuils)

    # -------------------------------------------------------------- signaux
    @staticmethod
    def _numeriques(m):
        ir = m.get("ir")
        lb = (m.get("lb") or 0) * 2
        vt = m.get("vt") if (m.get("nv") or 0) >= 50 else None
        pub = public(m) or 6.8
        iv = m.get("iv") or m.get("nv") or 0
        r = m.get("r") or 0
        a = m.get("a") or 2005
        return [pub, max(0.0, pub - 7.0), max(0.0, pub - 7.8), max(0.0, 6.2 - pub),
                (lb - (ir or lb)) if lb and ir else 0.0, 1.0 if lb else 0.0, 1.0 if ir else 0.0, (vt - pub) if vt else 0.0,
                math.log10(1 + iv), (r / 60.0) if m.get("ty") != "t" and r else 1.7, max(0.0, r / 60.0 - 2.4) if m.get("ty") != "t" else 0.0,
                (a - 2005) / 20.0, max(0.0, (1980 - a) / 20.0), 1.0 if m.get("ty") == "t" else 0.0]

    LIB_NUM = ["public", "public", "public", "public", "public", "public", "public", "public", "popularite", "duree", "duree", "annee", "annee", "format"]

    def _colonnes(self):
        cols = [("num", i) for i in range(len(self.num_moy))]
        cols += [("fam", f) for f in FAMILLES]
        cols += [("crit", cr) for cr in sorted(self.crit_moy)]
        cols += [("knn", "reste"), ("knn", "masse"), ("synopsis", "reste"), ("synopsis", "masse"),
                 ("reco", "vers"), ("reco", "de"), ("reco", "nb")]
        if self.amis_k:
            cols += [("amis", "reste"), ("amis", "nb")]
        return cols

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

    def _effet(self, k, sans=None, st=None):
        st = st or self.st
        mini, kk, _ = FAMILLES[k[0]]
        n, s, w = st["N"].get(k, 0), st["S"].get(k, 0.0), st["W"].get(k, 0.0)
        if sans is not None:
            n, s, w = n - 1, s - sans[1] * sans[0], w - sans[0]
        if n < mini or w <= 0:
            return None
        return s / (w + kk), n, w / (w + kk)

    def _familles(self, tr, exclure=None, st=None):
        r_ex = self.reste.get(exclure) if exclure else None
        pw = self.wr.get(exclure, 1.0) if exclure else 1.0
        res = {}
        for fam, i, w in tr:
            e = self._effet((fam, i), (w * pw, r_ex) if r_ex is not None else None, st)
            if e:
                res.setdefault(fam, []).append((i, e[0], e[1], e[2] * w))
        return res

    def _crit(self, tr, exclure=None, st=None):
        st = st or self.st
        res = {}
        det_ex = (self.details.get(exclure) or {}) if exclure else {}
        for cr, moy in self.crit_moy.items():
            fams = CRITERES[cr]
            tot, poids, parts = 0.0, 0.0, []
            for fam, i, w in tr:
                if fam not in fams:
                    continue
                k = (cr, fam, i)
                s, ww = st["CS"].get(k, 0.0), st["CW"].get(k, 0.0)
                v = det_ex.get(cr)
                if isinstance(v, (int, float)) and v > 0:
                    s, ww = s - w * (v - moy), ww - w
                if ww <= 0.5:
                    continue
                e = s / (ww + 2.0)
                tot += w * e
                poids += w
                parts.append((fam, i, w * e))
            if poids:
                res[cr] = (tot / poids, parts)
        return res

    def _voisins(self, tr, exclure=None, k=20, st=None):
        st = st or self.st
        sim = {}
        for fam, i, w in tr:
            idf = st["idf"].get((fam, i))
            if not idf:
                continue
            for c, w2 in st["post"].get((fam, i), ()):
                if c != exclure:
                    sim[c] = sim.get(c, 0.0) + idf * min(w, w2)
        return sorted(sim.items(), key=lambda x: -x[1])[:k]

    def _voisins_sy(self, mots, exclure=None, k=15, st=None):
        st = st or self.st
        sim = {}
        for w in set(mots or ()):
            idf = st["idf_sy"].get(w)
            if not idf:
                continue
            for c in st["post_sy"].get(w, ()):
                if c != exclure:
                    sim[c] = sim.get(c, 0.0) + idf
        return sorted(((c, s) for c, s in sim.items() if s >= 4.0), key=lambda x: -x[1])[:k]

    def _recos(self, cle, m, exclure=None, st=None):
        """(moyenne des restes des films notés qui recommandent celui-ci, de ceux qu'il recommande, nombre)."""
        st = st or self.st
        g = st["garder"]
        vers = [(c, w) for c, w in st["rec_vers"].get(cle, ()) if c != exclure and c in g]
        de = [(c, w) for c, w in (self.rec_de.get(cle) if cle in self.rec_de else self._recos_de(cle, m)) if c != exclure and c in g]
        sv = sum(w * self.reste[c] for c, w in vers) / (sum(w for _, w in vers) + 3.0) if vers else 0.0
        sd = sum(w * self.reste[c] for c, w in de) / (sum(w for _, w in de) + 3.0) if de else 0.0
        return sv, sd, len(vers) + len(de), vers, de

    def _amis_parts(self, cle, exclure=None, st=None):
        st = st or self.st
        parts = []
        for a, e in st["amis"].items():
            f = e["notes"].get(cle)
            if f is None:
                continue
            g = f - e["moy"]
            sgg, sgr, n = e["sgg"], e["sgr"], e["n"]
            if exclure is not None and exclure in e["notes"] and exclure in self.reste:
                g0 = e["notes"][exclure] - e["moy"]
                sgg, sgr, n = sgg - g0 * g0, sgr - g0 * self.reste[exclure], n - 1
            if n < 5:
                continue
            parts.append((a, f, sgr / (sgg + 8.0) * g, n / (n + 10.0)))
        return parts

    def _signaux(self, cle, m, tr, exclure=None, detail=False, st=None):
        x = list(self._numeriques(m))
        fams = self._familles(tr, exclure, st)
        for f in FAMILLES:
            l = fams.get(f)
            x.append(sum(e * cw for _, e, _, cw in l) / sum(cw for _, _, _, cw in l) if l else 0.0)
        crit = self._crit(tr, exclure, st) if self.crit_moy else {}
        x += [crit[cr][0] if cr in crit else 0.0 for cr in sorted(self.crit_moy)]
        vois = self._voisins(tr, exclure, st=st)
        masse = sum(s for _, s in vois)
        x.append(sum(s * self.reste[c] for c, s in vois) / (masse + 4.0) if vois else 0.0)
        x.append(math.log1p(masse))
        vsy = self._voisins_sy(m.get("sy"), exclure, st=st)
        msy = sum(s for _, s in vsy)
        x.append(sum(s * self.reste[c] for c, s in vsy) / (msy + 8.0) if vsy else 0.0)
        x.append(math.log1p(msy))
        sv, sd, nr, rv, rd = self._recos(cle, m, exclure, st)
        x += [sv, sd, math.log1p(nr)]
        am = []
        if self.amis_k:
            am = self._amis_parts(cle, exclure, st) if cle else []
            x.append(sum(v * cf for _, _, v, cf in am) / sum(cf for _, _, _, cf in am) if am else 0.0)
            x.append(float(len(am)))
        if detail:
            return x, fams, crit, vois, am, vsy, rv, rd
        return x

    def _evidence(self, x):
        """Ce qu'on sait d'un film : personnes connues, films proches, recommandations, amis (pour la prudence)."""
        i0 = len(self.num_moy)
        fam = sum(1 for j, f in enumerate(FAMILLES) if f in PERSONNES and x[i0 + j])
        k = self.cols.index(("knn", "masse"))
        r = self.cols.index(("reco", "nb"))
        a = x[self.cols.index(("amis", "nb"))] if ("amis", "nb") in self.cols else 0
        return fam + x[k] + x[r] + 2 * a

    def _etaler(self, x):
        """Prédiction brute → note sur ta propre échelle (même répartition que tes vraies notes)."""
        R, Y = self.cal["R"], self.cal["Y"]
        n = len(R)
        if n < 2:
            return x
        if x <= R[0]:
            q = 0.0
        elif x >= R[-1]:
            q = 1.0
        else:
            lo, hi = 0, n - 1
            while hi - lo > 1:
                mid = (lo + hi) // 2
                if R[mid] <= x:
                    lo = mid
                else:
                    hi = mid
            q = (lo + (x - R[lo]) / (R[hi] - R[lo]) if R[hi] > R[lo] else lo) / (n - 1)
        pos = q * (len(Y) - 1)
        i = int(pos)
        return Y[i] if i >= len(Y) - 1 else Y[i] + (Y[i + 1] - Y[i]) * (pos - i)

    @staticmethod
    def _borne(v):
        return min(10.0, max(0.5, v))

    # -------------------------------------------------------------- prédire
    def predire(self, m, detail=False, cle=None):
        cle = cle or m.get("k")
        if not self.beta:
            p = self._borne(public(m) or self.mu)
            return {"pred": round(p, 1), "base": round(p, 1), "public": public(m), "pourquoi": []} if detail else round(p, 1)
        tr = traits(m, self.prix.get(cle, ()))
        ex = cle if cle in self.reste else None
        x, fams, crit, vois, am, vsy, rv, rd = self._signaux(cle, m, tr, exclure=ex, detail=True)
        z = [(v - mo) / sd for v, mo, sd in zip(x, self.x_moy, self.x_sd)]
        contrib = [b * zz for b, zz in zip(self.beta, z)]
        brut = self.mu + sum(contrib)
        ia = _appliquer_arbres(self.arbres, self.pas, _ranger(z, self.seuils)) if self.arbres else 0.0
        ev = self._evidence(x)
        adj = (self.prud[0] + (brut + ia - self.prud[0]) * (self.prud[1] if ev <= self.evid_med else 1.0)) if self.cal else brut + ia
        p = self._borne(self._etaler(adj)) if self.cal else self._borne(adj)
        if not detail:
            return round(p, 1)
        pq, groupes = [], {}
        for (typ, nom), c in zip(self.cols, contrib):
            if typ == "num":
                g = self.LIB_NUM[nom]
                groupes[g] = groupes.get(g, 0.0) + c
            elif typ == "fam":
                l = fams.get(nom) or []
                if not l or abs(c) < 0.02:
                    continue
                tot = sum(abs(e) * cw for _, e, _, cw in l) or 1
                for i, e, n, cw in sorted(l, key=lambda t: -abs(t[1]) * t[3])[:4]:
                    part = c * abs(e) * cw / tot
                    if abs(part) >= 0.04:
                        pq.append({"famille": nom, "id": i, "c": round(part, 2), "n": n})
            elif typ == "crit":
                if abs(c) >= 0.04 and nom in crit:
                    parts = sorted(crit[nom][1], key=lambda t: -abs(t[2]))[:2]
                    pq.append({"famille": "critere", "id": nom, "c": round(c, 2), "via": [[f, i] for f, i, _ in parts]})
            elif typ == "knn" and nom == "reste":
                if abs(c) >= 0.04 and vois:
                    pq.append({"famille": "semblables", "id": "", "c": round(c, 2), "films": [v[0] for v in vois[:4]]})
            elif typ == "synopsis" and nom == "reste":
                if abs(c) >= 0.04 and vsy:
                    pq.append({"famille": "synopsis", "id": "", "c": round(c, 2), "films": [v[0] for v in vsy[:3]]})
            elif typ == "reco" and nom in ("vers", "de"):
                l = rv if nom == "vers" else rd
                if abs(c) >= 0.04 and l:
                    pq.append({"famille": "reco_" + nom, "id": "", "c": round(c, 2), "films": [x2[0] for x2 in sorted(l, key=lambda t: -abs(self.reste[t[0]]))[:3]]})
            elif typ == "amis" and nom == "reste":
                if abs(c) >= 0.04 and am:
                    tot = sum(abs(v) * cf for _, _, v, cf in am) or 1
                    for a, f, v, cf in sorted(am, key=lambda t: -abs(t[2]) * t[3])[:3]:
                        pq.append({"famille": "ami", "id": a, "nom": self.amis_k[a]["nom"], "note": f, "c": round(c * abs(v) * cf / tot, 2)})
        fusion, autres = {}, []
        for d in pq:
            if d["famille"] in PERSONNES:
                e = fusion.setdefault(d["id"], {"famille": d["famille"], "id": d["id"], "c": 0.0, "n": d["n"], "roles": []})
                e["c"] += d["c"]
                if d["famille"] != "pers" and d["famille"] not in e["roles"]:
                    e["roles"].append(d["famille"])
                if e["famille"] == "pers" and d["famille"] != "pers":
                    e["famille"] = d["famille"]
                e["n"] = max(e["n"], d["n"])
            else:
                autres.append(d)
        pq = autres + [dict(e, c=round(e["c"], 2)) for e in fusion.values()]
        base = self.mu + groupes.pop("public", 0.0)
        for g, c in groupes.items():
            pq.append({"famille": g, "id": "", "c": round(c, 2)})
        if abs(ia) >= 0.04:
            pq.append({"famille": "ia", "id": "", "c": round(ia, 2)})
        ajust = p - self._borne(brut + ia)
        if abs(ajust) >= 0.04:
            pq.append({"famille": "calibrage", "id": "", "c": round(ajust, 2), "prudence": ev <= self.evid_med})
        du = [d for d in pq if d["famille"] == "duree"]
        if len(du) > 1:
            pq = [d for d in pq if d["famille"] != "duree"] + [{"famille": "duree", "id": next((d["id"] for d in du if d["id"]), ""), "c": round(sum(d["c"] for d in du), 2), "n": max(d.get("n", 0) for d in du)}]
        pq = [d for d in pq if abs(d["c"]) >= 0.04]
        pq.sort(key=lambda d: -abs(d["c"]))
        return {"pred": round(p, 1), "base": round(self._borne(base), 1), "public": public(m), "pourquoi": pq[:16],
                "prudence": ev <= self.evid_med, "ia": bool(self.arbres)}

    def personnes_aimees(self, mini=3, nb=40):
        l = []
        for k, n in self.st["N"].items():
            if k[0] in PERSONNES and k[0] != "pers" and n >= mini:
                e = self._effet(k)
                if e and e[0] > 0:
                    l.append((e[0] * e[2], k, n))
        return sorted(l, reverse=True)[:nb]

    def recos_aimees(self, seuil=8.0):
        """Les titres recommandés par les films que tu as le mieux notés : {clé: poids cumulé}."""
        res = {}
        for c, n, _ in self.films:
            if n >= seuil:
                for x, w in self.rec_de.get(c, ()):
                    if x not in self.note_de:
                        res[x] = res.get(x, 0.0) + w * (n - seuil + 1)
        return res

    def resume(self):
        poids = {}
        if self.beta:
            for (typ, nom), b in zip(self.cols, self.beta):
                g = self.LIB_NUM[nom] if typ == "num" else nom if typ == "fam" else typ
                poids[g] = round(poids.get(g, 0.0) + abs(b), 3)
        return {"n": self.n, "mae": round(self.mae, 2) if self.mae is not None else None,
                "mae_base": round(self.mae_base, 2) if self.mae_base is not None else None,
                "biais": round(self.biais, 2), "a_demi": self.a_demi, "a_un": self.a_un, "poids": poids,
                "criteres": sorted(self.crit_moy), "amis": len(self.amis_k), "lambda": getattr(self, "lam", None),
                "ia": self.ia_info and {k: self.ia_info.get(k) for k in ("t", "n", "tours", "recue")}, "duree": getattr(self, "duree", None)}


if __name__ == "__main__":     # essai à la main
    random.seed(1)
    metas, notes, details = {}, {}, {}
    for i in range(1500):
        real = random.randrange(150)
        g = random.choice([18, 35, 878, 27])
        r = random.randrange(80, 180)
        m = {"k": f"m:{i}", "ir": round(random.uniform(5, 9), 1), "re": [real], "g": [g], "a": random.randrange(1950, 2025),
             "ca": random.sample(range(1000, 1400), 8), "mc": random.sample(range(5000, 5600), 12), "eq": {"image": [real + 3000], "musique": [random.randrange(4000, 4080)]},
             "r": r, "rec": random.sample(range(1500), 10), "sy": random.sample(["reve", "secret", "guerre", "amour", "police", "espace", "famille", "vengeance"], 3)}
        metas[m["k"]] = m
        # une interaction : la SF longue plaît, la SF courte non
        bonus = (1.5 if real < 20 else 0) - (0.7 if g == 27 else 0) + ((0.8 if r > 140 else -0.8) if g == 878 else 0)
        notes[m["k"]] = max(0.5, min(10, round((m["ir"] + bonus + random.gauss(0, .6)) * 2) / 2))
        if random.random() < .3:
            details[m["k"]] = {"image": min(10, notes[m["k"]] + (1 if real < 20 else 0)), "musique": notes[m["k"]]}
    for lourd in (False, True):
        t = time.time()
        mo = Modele(notes, metas, details, lourd=lourd)
        print("lourd" if lourd else "léger", round(time.time() - t, 1), "s", {k: v for k, v in mo.resume().items() if k in ("mae", "mae_base", "a_demi", "a_un", "biais")})
        preds = [mo.loo[c] for c in mo.cles]
        print("  10 prédits :", sum(1 for p in preds if p >= 9.75), "— vrais 10 :", sum(1 for n in mo.y if n >= 9.75))
    print(mo.predire({"k": "m:x", "ir": 7, "re": [1], "g": [878], "a": 1995, "r": 160, "eq": {"image": [3001]}}, detail=True))
