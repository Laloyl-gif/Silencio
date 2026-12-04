"""Note prédite : ce que tu mettrais probablement à un titre que tu n'as pas vu. Une somme directe, au dixième :

    note prédite = base du public + Σ bonus/malus appris sur tes notes + proches/recos/amis + IA

1. La base : la moyenne brute IMDb / Letterboxd (×2), sans aucun réajustement. Si l'un manque, l'autre ; sinon TMDB.
   « Affinité par plateforme » : si, sur un genre, un réalisateur, une décennie…, tes notes suivent mieux IMDb (ou
   Letterboxd), la base penche vers cette plateforme pour ces films-là — appris, et seulement si c'est net.
2. Les bonus/malus : un modèle additif sur des milliers de traits (personnes rôle par rôle et toutes fonctions
   confondues, genres, thèmes, pays, langue, décennie, saga, sociétés, durée, format, prix gagnés, nominations,
   niveau du public) et leurs combinaisons (genre × niveau du public, genre × époque, deux genres, réalisateur × genre,
   genre × durée, pays × genre). Chaque effet part de « ta moyenne contre celle du public sur ces films », et tous sont
   ajustés ENSEMBLE (descente de coordonnées sur une régression ridge) : Nolan et Pattinson ne comptent pas deux fois
   le même film. La confiance est progressive (≈ 30 % de l'écart pour 1 film, 55 % pour 3, 80 % pour 10, 92 % pour 30).
   Tout joue dans les deux sens : un film moyen chez le public peut être fortement remonté, et inversement.
3. Les films et histoires proches, les recommandations TMDB / IMDb / Letterboxd, tes amis (par genre : tu peux être
   d'accord avec Lily sur l'horreur et pas sur la comédie) : des lignes à part, pondérées par ce qu'elles valent.
4. L'IA : des arbres de décision sur ce qui reste (PC, tous les 25 films notés ; le téléphone reçoit les arbres).

Pas de recentrage, pas de prudence : la somme est seulement bornée entre 0,5 et 10. Les évaluations sont honnêtes :
chaque film est prédit sans sa propre note (validation croisée).
"""
import math
import random
import time

MINI = 10
VERSION_IA = 4

PERSONNES = {"real", "scen", "acteur", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting", "pers"}
ROLES = ("scen", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting")
POIDS_ROLE = {"real": 1.0, "scen": .8, "acteur": .7, "musique": .5, "image": .5, "montage": .4, "decors": .3, "costumes": .25,
              "son": .25, "vfx": .25, "prod": .25, "casting": .2}
# pénalité ridge par famille : avec un poids 1, la part de l'écart retenue vaut n / (n + λ)
LAMBDA = {"real": 2.3, "scen": 2.5, "acteur": 2.3, "musique": 2.5, "image": 2.5, "montage": 3, "decors": 3, "costumes": 3, "son": 3,
          "vfx": 3, "prod": 3, "casting": 3, "pers": 3, "genre": 8, "pays": 6, "langue": 6, "decennie": 8, "motcle": 4, "societe": 4,
          "saga": 1.5, "prix": 3, "nom": 4, "duree": 8, "fmt": 8, "niveau": 6,
          "genre*niveau": 10, "genre*decennie": 10, "genre*genre": 10, "real*genre": 6, "genre*duree": 10, "pays*genre": 10, "aff": 12}
MAX_TRAITS = {"real": 3, "scen": 4, "acteur": 15, "musique": 2, "image": 2, "montage": 2, "decors": 2, "costumes": 2, "son": 2,
              "vfx": 2, "prod": 4, "casting": 2}
FAM_KNN = {"real": 3.0, "scen": 2.0, "acteur": 1.4, "musique": 1.2, "image": 1.2, "montage": 1.0, "decors": .8,
           "costumes": .6, "prod": .6, "motcle": 1.0, "saga": 3.0, "societe": .6, "genre": .4, "decennie": .3, "pays": .3, "langue": .3}
DEMI_VIE = 4.0
GROUPES = {"personnes": PERSONNES, "themes": {"motcle", "societe", "prix", "nom", "saga"},
           "genres": {"genre", "pays", "langue", "decennie", "duree", "fmt", "niveau"},
           "combos": {"genre*niveau", "genre*decennie", "genre*genre", "real*genre", "genre*duree", "pays*genre"}, "aff": {"aff"}}
GROUPE_DE = {f: g for g, fs in GROUPES.items() for f in fs}
NIVEAUX = [(6.0, "bas"), (6.8, "moyen"), (7.4, "bon"), (8.0, "tres_bon"), (99, "excellent")]


def _niveau(p):
    for s, n in NIVEAUX:
        if p < s:
            return n
    return "excellent"


def _duree_bin(m):
    r = m.get("r") or 0
    if m.get("ty") == "t" or not r:
        return None
    return "court" if r < 85 else "normal" if r < 115 else "long" if r < 145 else "tres_long"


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
    """[(famille, id, poids)] : tous les traits d'une fiche, combinaisons comprises."""
    eq = m.get("eq") or {}
    t = []
    pers = {}
    reals = (m.get("re") or eq.get("real") or eq.get("createur") or [])[:MAX_TRAITS["real"]]
    for i in reals:
        t.append(("real", str(i), 1.0))
        pers[str(i)] = 1.0
    for fam in ROLES:
        for i in (eq.get(fam) or [])[:MAX_TRAITS[fam]]:
            w = 0.5 if fam in ("prod", "casting") else 1.0
            t.append((fam, str(i), w))
            pers[str(i)] = max(pers.get(str(i), 0), POIDS_ROLE[fam])
    for o, i in enumerate((m.get("ca") or [])[:MAX_TRAITS["acteur"]]):
        w = 1.0 / (1 + 0.3 * o)
        t.append(("acteur", str(i), w))
        pers[str(i)] = max(pers.get(str(i), 0), POIDS_ROLE["acteur"] * w)
    t += [("pers", i, w) for i, w in pers.items()]
    genres = [str(g) for g in (m.get("g") or [])[:4]]
    t += [("genre", g, 1.0) for g in genres]
    pays = [p for p in (m.get("p") or [])[:3]]
    t += [("pays", p, 1.0) for p in pays]
    t += [("motcle", str(k), 0.6) for k in (m.get("mc") or [])[:40]]
    t += [("societe", str(s), 0.7) for s in (m.get("so") or [])[:5]]
    dec = str(m["a"] // 10 * 10) if m.get("a") else None
    if dec:
        t.append(("decennie", dec, 1.0))
    if m.get("l"):
        t.append(("langue", m["l"], 1.0))
    if m.get("col"):
        t.append(("saga", str(m["col"]), 1.0))
    du = _duree_bin(m)
    if du:
        t.append(("duree", du, 1.0))
    if m.get("fmt"):
        t.append(("fmt", str(m["fmt"]), 1.0))
    t += [("prix", p, 1.0) for p in prix]
    t += [("nom", p, 1.0) for p in noms if p not in prix]
    pub = base_publique(m)
    niv = _niveau(pub) if pub is not None else None
    if niv:
        t.append(("niveau", niv, 1.0))
    # combinaisons
    for g in genres:
        if niv:
            t.append(("genre*niveau", f"{g}|{niv}", 1.0))
        if dec:
            t.append(("genre*decennie", f"{g}|{dec}", 1.0))
        if du:
            t.append(("genre*duree", f"{g}|{du}", 1.0))
        for r in reals:
            t.append(("real*genre", f"{r}|{g}", 1.0))
        if pays:
            t.append(("pays*genre", f"{pays[0]}|{g}", 1.0))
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
    if m.get("p"):
        s.append("p:" + m["p"][0])
    if m.get("l"):
        s.append("l:" + m["l"])
    return s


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
                 lourd=False, coeurs=None, noms=None):
        t0 = time.time()
        self.metas, self.details, self.prix, self.noms = metas, details or {}, prix or {}, noms or {}
        self.amis, self.recos_ext, self.coeurs = amis or {}, recos or {}, coeurs or {}
        self.films = [(c, float(n), metas[c]) for c, n in notes.items() if n is not None and metas.get(c)]
        self.n = len(self.films)
        self.cles = [c for c, _, _ in self.films]
        self.idx = {c: i for i, c in enumerate(self.cles)}
        self.y = [n for _, n, _ in self.films]
        self.note_de = dict(zip(self.cles, self.y))
        self.mu = sum(self.y) / self.n if self.n else 6.5
        self.beta, self.feat, self.lam = [], {}, []
        self.loo, self.mae, self.mae_base, self.biais, self.a_demi, self.a_un = {}, None, None, 0.0, None, None
        self.arbres, self.pas, self.ia_info, self.w2 = [], 0.06, None, [0.0] * 6
        self.st = {"N": {}}
        if self.n < 3:
            return
        # poids des notes : les récentes comptent plus
        auj = time.time()
        self.poids = []
        for c in self.cles:
            d = (dates or {}).get(c) or ""
            try:
                age = max(0.0, (auj - time.mktime(time.strptime(d[:10], "%Y-%m-%d"))) / (365.25 * 86400)) if len(d) >= 10 else 3.0
            except ValueError:
                age = 3.0
            self.poids.append(max(0.25, 0.5 ** (age / DEMI_VIE)))
        yy = list(self.y)
        for k, c in enumerate(self.cles):
            if duels and c in duels:
                yy[k] = min(10.0, max(0.5, yy[k] + 0.2 * math.tanh(duels[c])))
        self.y_ap = yy
        # ---- 1. la base du public, brute
        self.base = [self._base(m) for _, _, m in self.films]
        r0 = [yy[k] - self.base[k] for k in range(self.n)]
        # ---- 2. les traits (et l'affinité par plateforme) en colonnes creuses
        self.tr = {c: traits(m, self.prix.get(c, ()), self.noms.get(c, ())) for c, _, m in self.films}
        lignes = []
        for c, _, m in self.films:
            lignes.append(self._ligne(c, m, creer=True))
        p = len(self.feat)
        self.cols = [[] for _ in range(p)]
        for i, l in enumerate(lignes):
            for j, x in l:
                self.cols[j].append((i, x))
        # statistiques par trait, pour expliquer (ta moyenne contre celle du public sur ses films)
        self.stat = [None] * p
        for j, col in enumerate(self.cols):
            n, sy, sb = 0, 0.0, 0.0
            for i, x in col:
                n += 1
                sy += self.y[i]
                sb += self.base[i]
            self.stat[j] = (n, sy / n if n else 0.0, sb / n if n else 0.0)
        self.st = {"N": {k: self.stat[j][0] for k, j in self.feat.items() if k[0] != "aff"}}
        # la confiance de chaque type de trait est réglée sur tes notes : pour chaque groupe (personnes, thèmes, genres,
        # combinaisons, affinité), on essaie plusieurs niveaux de confiance et on garde celui qui se trompe le moins
        self.fam_de = [None] * p
        for (fam, i), j in self.feat.items():
            self.fam_de[j] = fam
        self.mult = {g: 1.0 for g in GROUPES}
        ordre = list(range(self.n))
        random.Random(5).shuffle(ordre)

        def erreur_cv(nb=3):
            tot = 0.0
            for b in range(nb):
                test = ordre[b::nb]
                ts = set(test)
                app = [i for i in range(self.n) if i not in ts]
                beta_b = self._descente(lignes, r0, app, passes=8)
                tot += sum(self.poids[i] * abs(r0[i] - sum(beta_b[j] * x for j, x in lignes[i])) for i in test)
            return tot

        mult_recu = (ia or {}).get("mult") if (ia or {}).get("v") == VERSION_IA else None
        if mult_recu and not lourd:
            self.mult.update(mult_recu)                  # réglages calculés sur le PC : pas besoin de les refaire
            self._appliquer_mult()
        elif self.n >= 40:
            self._appliquer_mult()
            meilleure = erreur_cv()
            for g in GROUPES:
                garde = depart_g = self.mult[g]
                for essai in (0.4, 2.5, 6.0):
                    self.mult[g] = depart_g * essai
                    self._appliquer_mult()
                    e = erreur_cv()
                    if e < meilleure - 1e-9:
                        meilleure, choix = e, self.mult[g]
                    else:
                        choix = None
                    self.mult[g] = garde
                    if choix is not None:
                        self.mult[g] = garde = choix
                self._appliquer_mult()
        self.beta = self._descente(lignes, r0, list(range(self.n)))
        s1 = [sum(self.beta[j] * x for j, x in l) for l in lignes]
        # prédictions honnêtes : chaque film est prédit par un modèle qui n'a pas vu sa note (validation croisée en 5 blocs)
        s1_cv = [0.0] * self.n
        for b in range(5):
            test = set(ordre[b::5])
            app = [i for i in range(self.n) if i not in test]
            beta_b = self._descente(lignes, r0, app, depart=self.beta, passes=8)
            for i in test:
                s1_cv[i] = sum(beta_b[j] * x for j, x in lignes[i])
        res1 = [r0[k] - s1_cv[k] for k in range(self.n)]
        self.res1 = dict(zip(self.cles, res1))
        # ---- 3. films/histoires proches, recommandations, amis : sur ce qui reste
        self._index_proches()
        self.amis_k = self._amis_stats()
        X2 = [self._signaux2(c, m, exclure=c) for c, _, m in self.films]
        self.w2, loo2 = _ridge_dense(X2, res1, 3.0 + 0.01 * self.n, self.poids)
        self.w2 = [max(0.0, w) for w in self.w2]
        s2_cv = [sum(w * x for w, x in zip(self.w2, X2[k])) for k in range(self.n)]
        res2 = [res1[k] - s2_cv[k] for k in range(self.n)]
        honnete = [self.base[k] + s1_cv[k] + s2_cv[k] for k in range(self.n)]
        # ---- 4. l'IA (arbres) sur ce qui reste encore
        Z = [self._entree_ia(self.films[k][2], self.base[k], s1_cv[k], X2[k]) for k in range(self.n)]
        self.seuils = [_seuils([z[j] for z in Z]) for j in range(len(Z[0]))]
        Zb = [_ranger(z, self.seuils) for z in Z]
        if lourd and self.n >= 60:
            tours = 160 if self.n >= 300 else 90
            ordre = list(range(self.n))
            random.Random(3).shuffle(ordre)
            cv = [0.0] * self.n
            for b in range(3):
                test = set(ordre[b::3])
                app = [i for i in range(self.n) if i not in test]
                arb = _boosting([Zb[i] for i in app], [res2[i] for i in app], tours=tours)
                for i in test:
                    cv[i] = self.pas * sum(_valeur(a, Zb[i]) for a in arb)
            avec = [h + c for h, c in zip(honnete, cv)]
            err = lambda l: sum(abs(self._borne(v) - self.y[k]) for k, v in enumerate(l))
            utile = err(avec) < err(honnete) - 0.002 * self.n      # l'IA n'est gardée que si elle fait mieux, prouvé sur des films qu'elle n'a pas vus
            self.ia_info = {"v": VERSION_IA, "t": time.time(), "n": self.n, "tours": tours, "utile": utile}
            if utile:
                self.arbres = _boosting(Zb, res2, tours=tours)
                honnete = avec
        elif ia and ia.get("v") == VERSION_IA:
            if ia.get("arbres") and len(ia.get("seuils") or []) == len(Z[0]):
                self.arbres, self.seuils = ia["arbres"], ia["seuils"]
                honnete = [h + self.pas * sum(_valeur(a, _ranger(z, self.seuils)) for a in self.arbres) for h, z in zip(honnete, Z)]
            self.ia_info = {k: ia.get(k) for k in ("v", "t", "n", "tours", "utile")}
            self.ia_info["recue"] = True
        fin = [self._borne(h) for h in honnete]
        self.loo = dict(zip(self.cles, fin))
        ec = [abs(fin[k] - self.y[k]) for k in range(self.n)]
        self.mae = sum(ec) / self.n
        self.mae_base = sum(abs(self._borne(self.base[k]) - self.y[k]) for k in range(self.n)) / self.n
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
    def _base(self, m):
        b = base_publique(m)
        return b if b is not None else self.mu

    def _ligne(self, c, m, creer=False, tr=None):
        """[(colonne, valeur)] d'un film : ses traits, et l'écart IMDb − Letterboxd par segment (affinité)."""
        l = []
        for fam, i, w in (tr if tr is not None else self.tr[c]):
            k = (fam, i)
            j = self.feat.get(k)
            if j is None:
                if not creer:
                    continue
                j = self.feat[k] = len(self.feat)
                self.lam.append(LAMBDA.get(fam, 5))
            l.append((j, w))
        ir, lb, _ = notes_publiques(m)
        if ir is not None and lb is not None and abs(ir - lb) > 0.05:
            d = (ir - lb) / 2                   # > 0 : pencher vers IMDb monte la base
            for s in segments_affinite(m):
                k = ("aff", s)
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
            self.lam[j] = LAMBDA.get(fam, 5) * self.mult.get(GROUPE_DE.get(fam, "genres"), 1.0)

    def _descente(self, lignes, r, garder, depart=None, passes=18):
        """Ridge pondérée par descente de coordonnées : tous les effets ajustés ensemble."""
        p = len(self.feat)
        g = set(garder)
        beta = list(depart) if depart else [0.0] * p
        e = [0.0] * self.n
        for i in garder:
            e[i] = r[i] - sum(beta[j] * x for j, x in lignes[i])
        W = [0.0] * p
        for j, col in enumerate(self.cols):
            W[j] = sum(self.poids[i] * x * x for i, x in col if i in g)
        if not depart:
            self._W = W
        for _ in range(passes):
            dmax = 0.0
            for j, col in enumerate(self.cols):
                if not W[j]:
                    continue
                num = 0.0
                for i, x in col:
                    if i in g:
                        num += self.poids[i] * x * (e[i] + x * beta[j])
                nb = num / (W[j] + self.lam[j])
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
            sgr = sum((f - moy) * self.res1[c] for c, f in com)
            par_g = {}
            for c, f in com:
                for g in (self.metas[c].get("g") or [])[:4]:
                    x = par_g.setdefault(str(g), [0.0, 0.0, 0])
                    x[0] += (f - moy) ** 2
                    x[1] += (f - moy) * self.res1[c]
                    x[2] += 1
            res[a] = {"moy": moy, "sgg": sgg, "sgr": sgr, "n": len(com), "nom": e.get("nom") or a, "notes": nts, "genres": par_g}
        return res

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
            ex = exclure if exclure in e["notes"] and exclure in self.res1 else None
            if ex:
                g0 = e["notes"][ex] - e["moy"]
                sgg, sgr, n = sgg - g0 * g0, sgr - g0 * self.res1[ex], n - 1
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
                        sg, sr = sg - g0 * g0, sr - g0 * self.res1[ex]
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
        sa = sum(v * cf for _, _, v, cf, _ in am) / sum(cf for _, _, _, cf, _ in am) if am else 0.0
        x = [knn, syn, rv, rd, sa, 0.0]
        if detail:
            return x, vois, vsy, vers, de, am
        return x

    GENRES_IA = [18, 35, 28, 53, 27, 878, 10749, 80, 99, 16, 12, 14, 9648, 10752, 36, 10402, 37]

    def _entree_ia(self, m, base, s1=None, x2=None):
        """Ce que voient les arbres : seulement la fiche (rien de calculé à partir de tes notes, pour ne pas tricher)."""
        ir, lb, vt = notes_publiques(m)
        g = set(m.get("g") or [])
        return [base, ir or 0.0, lb or 0.0, (ir - lb) if ir and lb else 0.0, math.log10(1 + (m.get("iv") or m.get("nv") or 0)),
                (m.get("r") or 0) / 60.0, ((m.get("a") or 2005) - 2005) / 20.0, 1.0 if m.get("ty") == "t" else 0.0,
                1.0 if m.get("l") == "en" else 0.0, 1.0 if m.get("l") == "fr" else 0.0, float(len(m.get("p") or []))] + [1.0 if x in g else 0.0 for x in self.GENRES_IA]

    @staticmethod
    def _borne(v):
        return min(10.0, max(0.5, v))

    def exporter_ia(self):
        if not self.ia_info or self.ia_info.get("recue"):
            return None
        return dict(self.ia_info, arbres=self.arbres, seuils=self.seuils, mult=self.mult)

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
    def predire(self, m, detail=False, cle=None):
        cle = cle or m.get("k")
        base = self._base(m)
        if not self.beta:
            p = self._borne(base)
            return {"pred": round(p, 1), "base": round(p, 1), "pourquoi": []} if detail else round(p, 1)
        tr = traits(m, self.prix.get(cle, ()), self.noms.get(cle, ()))
        l = self._ligne(cle, m, tr=tr)
        s1 = sum(self.beta[j] * x for j, x in l)
        ex = cle if cle in self.idx else None
        x2, vois, vsy, vers, de, am = self._signaux2(cle, m, exclure=ex, detail=True, tr=tr)
        s2 = [w * x for w, x in zip(self.w2, x2)]
        ia = 0.0
        if self.arbres:
            z = self._entree_ia(m, base, s1, x2)
            ia = self.pas * sum(_valeur(a, _ranger(z, self.seuils)) for a in self.arbres)
        p = self._borne(base + s1 + sum(s2) + ia)
        if not detail:
            return round(p, 1)
        return self._expliquer(m, cle, p, base, l, s2, vois, vsy, vers, de, am, ia)

    def _expliquer(self, m, cle, p, base, l, s2, vois, vsy, vers, de, am, ia):
        inv = getattr(self, "_inv", None)
        if inv is None:
            inv = self._inv = {j: k for k, j in self.feat.items()}
        lignes = []
        aff = 0.0
        pers = {}
        for j, x in l:
            c = self.beta[j] * x
            fam, i = inv[j]
            if fam == "aff":
                aff += c
                continue
            if abs(c) < 0.005:
                continue
            n, my, mb = self.stat[j]
            W = self._W[j]
            d = {"famille": fam, "id": i, "c": round(c, 3), "n": n, "ta_moy": round(my, 2), "pub_moy": round(mb, 2),
                 "ecart": round(my - mb, 2), "confiance": round(W / (W + self.lam[j]), 2), "effet": round(self.beta[j], 3), "poids": round(x, 2)}
            if fam in PERSONNES:
                e = pers.setdefault(i, {"famille": fam, "id": i, "c": 0.0, "roles": [], "parts": []})
                e["c"] += c
                e["parts"].append(d)
                if fam != "pers" and fam not in e["roles"]:
                    e["roles"].append(fam)
                if e["famille"] == "pers" and fam != "pers":
                    e["famille"] = fam
            else:
                lignes.append(d)
        for e in pers.values():
            principal = max(e["parts"], key=lambda d: d["n"])
            lignes.append({"famille": e["famille"], "id": e["id"], "c": round(e["c"], 3), "roles": e["roles"], "n": principal["n"],
                           "ta_moy": principal["ta_moy"], "pub_moy": principal["pub_moy"], "ecart": principal["ecart"],
                           "confiance": principal["confiance"], "parts": e["parts"]})
        if abs(aff) >= 0.01:
            ir, lb, _ = notes_publiques(m)
            lignes.append({"famille": "affinite", "id": "imdb" if aff * ((ir or 0) - (lb or 0)) > 0 else "lb", "c": round(aff, 3)})
        noms = ["semblables", "synopsis", "reco_vers", "reco_de", "amis", "_"]
        for k, c in enumerate(s2):
            if abs(c) < 0.01:
                continue
            nom = noms[k]
            d = {"famille": nom, "id": "", "c": round(c, 3)}
            if nom == "semblables":
                d["films"] = [v[0] for v in vois[:4]]
            elif nom == "synopsis":
                d["films"] = [v[0] for v in vsy[:3]]
            elif nom in ("reco_vers", "reco_de"):
                src = vers if nom == "reco_vers" else de
                d["films"] = [v[0] for v in sorted(src, key=lambda t: -abs(self.res1.get(t[0], 0)))[:3]]
            elif nom == "amis":
                tot = sum(abs(v) * cf for _, _, v, cf, _ in am) or 1
                for a, f, v, cf, kk in sorted(am, key=lambda t: -abs(t[2]) * t[3])[:4]:
                    lignes.append({"famille": "ami", "id": a, "nom": self.amis_k[a]["nom"], "note": f, "c": round(c * abs(v) * cf / tot, 3),
                                   "accord": round(kk, 2), "n": self.amis_k[a]["n"], "moy": round(self.amis_k[a]["moy"], 2)})
                continue
            lignes.append(d)
        if abs(ia) >= 0.01:
            lignes.append({"famille": "ia", "id": "", "c": round(ia, 3)})
        lignes = [d for d in lignes if abs(d["c"]) >= 0.02]
        lignes.sort(key=lambda d: -abs(d["c"]))
        ir, lb, vt = notes_publiques(m)
        return {"pred": round(p, 1), "base": round(base, 2), "imdb": ir, "lb": round(lb / 2, 2) if lb else None, "tmdb": vt,
                "pourquoi": lignes[:24], "total": round(base + sum(d["c"] for d in lignes), 2), "coeur": round(self.proba_coeur(p), 2),
                "ia": bool(self.arbres)}

    def personnes_aimees(self, mini=3, nb=40):
        l = []
        for (fam, i), j in self.feat.items():
            if fam in PERSONNES and fam != "pers" and self.stat[j][0] >= mini and self.beta[j] > 0:
                l.append((self.beta[j], (fam, i), self.stat[j][0]))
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
        poids = {}
        if self.beta:
            inv = {j: k for k, j in self.feat.items()}
            for j, col in enumerate(self.cols):
                fam = inv[j][0]
                poids[fam] = poids.get(fam, 0.0) + sum(abs(self.beta[j] * x) for _, x in col)
            for k, nom in enumerate(["semblables", "synopsis", "reco_vers", "reco_de", "amis"]):
                poids[nom] = self.w2[k] * self.n * 0.3
            tot = sum(poids.values()) or 1
            poids = {k: round(v / tot, 3) for k, v in poids.items()}
        fin = list(self.loo.values())
        return {"n": self.n, "mae": round(self.mae, 2) if self.mae is not None else None,
                "mae_base": round(self.mae_base, 2) if self.mae_base is not None else None,
                "biais": round(self.biais, 2), "a_demi": self.a_demi, "a_un": self.a_un, "poids": poids,
                "dynamique": {"min": round(min(fin), 1), "max": round(max(fin), 1)} if fin else None,
                "ia": self.ia_info and {k: self.ia_info.get(k) for k in ("t", "n", "tours", "recue", "utile")}, "duree": getattr(self, "duree", None),
                "traits": len(self.feat)}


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
