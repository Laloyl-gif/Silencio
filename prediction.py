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
VERSION_IA = 5

PERSONNES = {"real", "scen", "acteur", "musique", "image", "montage", "pers"}
ROLES = ("scen", "musique", "image", "montage")
# coefficients de départ des métiers (part de l'écart retenue, en plus de la confiance) ; ajustés ensuite sur tes notes
COEF0 = {"real": 1.0, "scen": 0.8, "image": 0.5, "musique": 0.4, "montage": 0.4, "acteur": 0.5, "pers": 0.5}
ACTEURS_2 = 0.6                     # acteurs 4 à 6 : 0,6 × le coefficient des acteurs (0,5 → 0,3)
# pénalité ridge par famille : la confiance vaut n / (n + λ) (1 film 50 %, 3 films 75 %, 10 films 91 % pour les personnes)
LAMBDA = {"real": 1.0, "scen": 1.0, "acteur": 1.0, "musique": 1.0, "image": 1.0, "montage": 1.0, "pers": 1.0,
          "genre": 4, "decennie": 4, "motcle": 3, "saga": 1, "prix": 2, "nom": 3, "facon": 0.5,
          "genre*niveau": 6, "genre*decennie": 6, "genre*genre": 6, "real*genre": 3, "aff": 8}
MAX_TRAITS = {"real": 3, "scen": 3, "acteur": 6, "musique": 2, "image": 2, "montage": 2}
FAM_KNN = {"real": 3.0, "scen": 2.0, "acteur": 1.4, "musique": 1.2, "image": 1.2, "montage": 1.0, "motcle": 1.0, "saga": 3.0,
           "genre": .4, "decennie": .3}
DEMI_VIE = 4.0
GROUPES = {"themes": {"motcle", "prix", "nom", "saga"}, "genres": {"genre", "decennie"},
           "combos": {"genre*niveau", "genre*decennie", "genre*genre", "real*genre"}, "aff": {"aff"}}
GROUPE_DE = {f: g for g, fs in GROUPES.items() for f in fs}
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
        sp = sum(self.poids)
        self.m_b = sum(w * b for w, b in zip(self.poids, self.base)) / sp           # moyenne du public sur tes films
        self.mu = sum(w * y for w, y in zip(self.poids, self.y)) / sp               # ta moyenne (les notes récentes comptent plus)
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
        self.st = {"N": {k: self.stat[j][0] for k, j in self.feat.items() if k[0] not in ("aff", "facon")}}
        # la confiance de chaque type de trait est réglée sur tes notes : pour chaque groupe (personnes, thèmes, genres,
        # combinaisons, affinité), on essaie plusieurs niveaux de confiance et on garde celui qui se trompe le moins
        self.fam_de = [None] * p
        for (fam, i), j in self.feat.items():
            self.fam_de[j] = fam
        self.mult = {g: 1.0 for g in GROUPES}
        self.coefs = dict(COEF0)
        self._appliquer_coefs()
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
            self.coefs.update((ia or {}).get("coefs") or {})
            self._appliquer_mult()
            self._appliquer_coefs()
        elif self.n >= 40:
            # 1) les coefficients des métiers, en partant de ceux de départ (réalisation 1, scénario 0,8…)
            self._appliquer_mult()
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
                chercher(lambda r=r: self.coefs[r], ecrire_coef, (0.6, 1.5), (0.05, 1.6))
            # 2) la confiance des autres traits (thèmes, genres, combinaisons, plateformes)
            for g in GROUPES:
                def ecrire_mult(v, g=g):
                    self.mult[g] = v
                    self._appliquer_mult()
                chercher(lambda g=g: self.mult[g], ecrire_mult, (2.0, 0.5), (0.25, 16.0))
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
        # ---- 5. l'amplification : tes goûts sont plus tranchés que la somme ne le dit ? On mesure, sur les prédictions
        # honnêtes, combien tu t'écartes vraiment de ta moyenne quand la somme s'en écarte d'un point (vers le haut et
        # vers le bas séparément). Jamais de recentrage : le facteur est au moins 1.
        self.amp = {}
        for sens in (1, -1):
            num = den = 0.0
            nb = 0
            for k in range(self.n):
                d = honnete[k] - self.mu
                if d * sens > 0:
                    num += self.poids[k] * d * (self.y[k] - self.mu)
                    den += self.poids[k] * d * d
                    nb += 1
            k_ = num / den if den > 1e-9 else 1.0
            k_ = 1.0 + (k_ - 1.0) * nb / (nb + 20.0)
            self.amp["haut" if sens > 0 else "bas"] = round(min(2.5, max(1.0, k_)), 3)
        honnete = [self._amplifier(h) for h in honnete]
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
    def _amplifier(self, v):
        d = v - self.mu
        amp = getattr(self, "amp", None) or {}
        return self.mu + d * (amp.get("haut", 1.0) if d > 0 else amp.get("bas", 1.0))

    def _appliquer_coefs(self):
        self.cf = [self.coefs.get(fam, 1.0) for fam in self.fam_de]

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
        # ta façon de noter : un décalage (tu notes plus haut ou plus bas que le public) et un étirement (quand le public
        # monte d'un point, tu montes de plus ou de moins d'un point)
        for k, x in ((("facon", "decalage"), 1.0), (("facon", "etirement"), self._base(m) - self.m_b)):
            j = self.feat.get(k)
            if j is None:
                if not creer:
                    continue
                j = self.feat[k] = len(self.feat)
                self.lam.append(LAMBDA["facon"])
            l.append((j, x))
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
            self.lam[j] = LAMBDA.get(fam, 5) * self.mult.get(GROUPE_DE.get(fam), 1.0)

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
                nb = self.cf[j] * num / (W[j] + self.lam[j])        # coefficient du métier (1 hors personnes)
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
        return dict(self.ia_info, arbres=self.arbres, seuils=self.seuils, mult=self.mult, coefs=self.coefs)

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
        somme = base + s1 + sum(s2) + ia
        amp = self._amplifier(somme) - somme
        p = self._borne(somme + amp)
        if not detail:
            return round(p, 1)
        return self._expliquer(m, cle, p, base, l, s2, vois, vsy, vers, de, am, ia, amp, somme)

    def _expliquer(self, m, cle, p, base, l, s2, vois, vsy, vers, de, am, ia, amp=0.0, somme=None):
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
            if fam == "facon":
                if abs(c) >= 0.01:
                    d = {"famille": "facon", "id": i, "c": round(c, 3), "ta_moy": round(self.mu, 2), "pub_moy": round(self.m_b, 2)}
                    if i == "etirement":
                        pente = 1 + self.beta[j]
                        a0 = self.beta[self.feat[("facon", "decalage")]]
                        d.update(pente=round(pente, 2), public=round(base, 2),
                                 exemples=[[v, round(v + a0 + self.beta[j] * (v - self.m_b), 1)] for v in (6.0, 7.0, 8.0, 8.5)])
                    else:
                        d["decalage"] = round(self.beta[j], 2)
                    lignes.append(d)
                continue
            if abs(c) < 0.005:
                continue
            n, my, mb = self.stat[j]
            W = self._W[j]
            d = {"famille": fam, "id": i, "c": round(c, 3), "n": n, "ta_moy": round(my, 2), "pub_moy": round(mb, 2),
                 "ecart": round(my - mb, 2), "confiance": round(W / (W + self.lam[j]), 2), "effet": round(self.beta[j], 3), "poids": round(x, 2)}
            if fam in COEF0:
                d["coef"] = round(self.coefs[fam], 2)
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
        if abs(amp) >= 0.01:
            k = self.amp.get("haut" if somme > self.mu else "bas", 1.0)
            lignes.append({"famille": "amplif", "id": "haut" if somme > self.mu else "bas", "c": round(amp, 3), "facteur": k,
                           "ta_moy": round(self.mu, 2), "somme": round(somme, 2)})
        lignes = [d for d in lignes if abs(d["c"]) >= 0.02]
        lignes.sort(key=lambda d: -abs(d["c"]))
        ir, lb, vt = notes_publiques(m)
        return {"pred": round(p, 1), "base": round(base, 2), "imdb": ir, "lb": round(lb / 2, 2) if lb else None, "tmdb": vt,
                "pourquoi": lignes[:24], "total": round(base + sum(d["c"] for d in lignes), 2), "coeur": round(self.proba_coeur(p), 2),
                "ia": bool(self.arbres)}

    def _facon(self):
        if not self.beta or ("facon", "decalage") not in self.feat:
            return None
        a0, b = self.beta[self.feat[("facon", "decalage")]], self.beta[self.feat[("facon", "etirement")]]
        return {"ta_moy": round(self.mu, 2), "pub_moy": round(self.m_b, 2), "decalage": round(a0, 2), "pente": round(1 + b, 2)}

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
                "traits": len(self.feat), "coefs": {k: round(v, 2) for k, v in getattr(self, "coefs", {}).items()},
                "amplif": getattr(self, "amp", None), "facon": self._facon()}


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
