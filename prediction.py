"""Note prédite : ce que tu mettrais probablement à un titre que tu n'as pas vu.

Le modèle combine tout ce qui a du sens, chaque signal avec un poids appris sur TES notes :

1. Le public : note IMDb (avec des paliers : tu ne réagis pas pareil à 6,5 et à 8,5), moyenne Letterboxd, TMDB, nombre de
   votes (tu aimes peut-être les films confidentiels), durée, année, film ou série.
2. Les personnes, rôle par rôle (réalisation, scénario, acteurs selon leur place au générique, musique, photo, montage,
   décors, costumes, son, effets, production, casting) et toutes fonctions confondues : l'écart moyen entre ta note et ce
   que le public laissait attendre, sur leurs films que tu as vus. Plus tu as vu de leurs films, plus l'effet compte.
3. Tes notes détaillées : un chef op dont tu notes toujours haut la photographie, un compositeur dont tu notes haut la
   musique… chaque critère devient un signal, et le poids de chaque critère dans ta note est appris.
4. Les films qui ressemblent : les titres que tu as notés qui partagent le plus de choses avec celui-ci (mêmes personnes,
   mêmes thèmes TMDB, même saga, même société…, les traits rares pesant plus lourd).
5. Les thèmes, genres, décennie, pays, langue, saga, sociétés, prix reçus (Palme, Oscar…).
6. Tes amis : la note de chaque ami (Silencio et Letterboxd), pondérée par votre accord passé.

Tout est appris par une régression ridge sur des signaux calculés « sans le film lui-même » (on ne triche pas), et le
réglage de la régularisation est choisi par validation « un film laissé de côté » exacte. Cette même validation donne la
fiabilité affichée et le « Silencio t'aurait prédit… ».
"""
import math

MINI = 10       # titres notés avant de prédire

# famille : (films minimum, rétrécissement vers 0, traits gardés par film)
FAMILLES = {
    "real": (2, 1.5, 3), "scen": (2, 2.0, 4), "acteur": (2, 2.5, 15), "musique": (2, 2.5, 2), "image": (2, 2.5, 2),
    "montage": (2, 3.0, 2), "decors": (2, 3.0, 2), "costumes": (2, 3.0, 2), "son": (2, 3.0, 2), "vfx": (2, 3.0, 2),
    "prod": (2, 3.0, 4), "casting": (2, 3.0, 2), "pers": (2, 2.0, 30),
    "genre": (3, 6.0, 5), "decennie": (3, 6.0, 1), "pays": (3, 6.0, 3), "langue": (3, 6.0, 1), "motcle": (3, 4.0, 40),
    "societe": (3, 4.0, 5), "saga": (1, 1.0, 1), "prix": (2, 3.0, 4), "duree": (4, 8.0, 1), "fmt": (4, 8.0, 1),
}
PERSONNES = {"real", "scen", "acteur", "musique", "image", "montage", "decors", "costumes", "son", "vfx", "prod", "casting", "pers"}
# poids d'un rôle dans la famille « pers » (une personne, toutes fonctions confondues)
POIDS_ROLE = {"real": 1.0, "scen": .8, "acteur": .7, "musique": .5, "image": .5, "montage": .4, "decors": .3, "costumes": .25,
              "son": .25, "vfx": .25, "prod": .25, "casting": .2}
# tes notes détaillées : quel critère dépend de quel métier
CRITERES = {"realisation": ("real",), "scenario": ("scen",), "dialogues": ("scen",), "personnages": ("scen", "acteur"),
            "fin": ("scen", "real"), "jeu": ("acteur",), "alchimie": ("acteur",), "image": ("image", "real"),
            "musique": ("musique",), "montage": ("montage", "real"), "decors": ("decors",), "da": ("decors", "real"),
            "costumes": ("costumes",), "son": ("son",), "effets": ("vfx",), "ambiance": ("real", "musique", "image"),
            "tension": ("real", "montage"), "emotion": ("real", "acteur", "musique"), "originalite": ("real", "scen"),
            "humour": ("scen", "acteur"), "suspense": ("real", "scen")}
FAM_KNN = {"real": 3.0, "scen": 2.0, "acteur": 1.4, "musique": 1.2, "image": 1.2, "montage": 1.0, "decors": .8,
           "costumes": .6, "prod": .6, "motcle": 1.0, "saga": 3.0, "societe": .6, "genre": .4, "decennie": .3, "pays": .3, "langue": .3}
LIB_FAM = {"real": "réalisation", "scen": "scénario", "acteur": "acteur·ice", "musique": "musique", "image": "photographie",
           "montage": "montage", "decors": "décors", "costumes": "costumes", "son": "son", "vfx": "effets", "prod": "production",
           "casting": "casting", "pers": "personne", "genre": "genre", "decennie": "décennie", "pays": "pays", "langue": "langue",
           "motcle": "thème", "societe": "société", "saga": "saga", "prix": "prix", "duree": "durée", "fmt": "format"}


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
        w = 1.0 / (1 + 0.3 * o)                               # la tête d'affiche compte plus que le 12e rôle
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
                    Mr, Mc = M[r], M[c]
                    M[r] = [a - f * b for a, b in zip(Mr, Mc)]
    return [row[n:] for row in M]


def _ridge(X, y, lams, pen=None):
    """Ridge sur colonnes déjà centrées-réduites ; choisit lambda par « un laissé de côté » exact.
    Retourne (beta, lambda, prédictions LOO)."""
    n, p = len(X), len(X[0]) if X else 0
    if not n or not p:
        return [0.0] * p, 0, [0.0] * n
    XtX = [[0.0] * p for _ in range(p)]
    Xty = [0.0] * p
    for x, yy in zip(X, y):
        for i in range(p):
            xi = x[i]
            if xi:
                Xty[i] += xi * yy
                row = XtX[i]
                for j in range(i, p):
                    row[j] += xi * x[j]
    for i in range(p):
        for j in range(i):
            XtX[i][j] = XtX[j][i]
    pen = pen or [1.0] * p
    meilleur = None
    for lam in lams:
        A = [[XtX[i][j] + (lam * pen[i] if i == j else 0.0) for j in range(p)] for i in range(p)]
        Ai = _inverse(A)
        beta = [sum(Ai[i][j] * Xty[j] for j in range(p)) for i in range(p)]
        loo, err = [], 0.0
        for x, yy in zip(X, y):
            nz = [(i, xi) for i, xi in enumerate(x) if xi]
            pred = sum(beta[i] * xi for i, xi in nz)
            h = sum(xi * sum(Ai[i][j] * xj for j, xj in nz) for i, xi in nz)
            r = (yy - pred) / max(1e-6, 1 - h)
            loo.append(yy - r)
            err += r * r
        if meilleur is None or err < meilleur[0]:
            meilleur = (err, beta, lam, loo)
    return meilleur[1], meilleur[2], meilleur[3]


class Modele:
    def __init__(self, notes, metas, details=None, amis=None, prix=None):
        """notes {clé: note/10} ; metas {clé: fiche compacte (ir, iv, lb si connus)} ; details {clé: {critère: note}} ;
        amis {ami: {"nom":…, "notes": {clé: note/10}}} ; prix {clé: [codes de prix]}."""
        self.metas, self.details, self.prix = metas, details or {}, prix or {}
        self.amis = amis or {}
        self.films = [(c, float(n), metas[c]) for c, n in notes.items() if n is not None and metas.get(c)]
        self.n = len(self.films)
        self.cles = [c for c, _, _ in self.films]
        self.y = [n for _, n, _ in self.films]
        self.mu = sum(self.y) / self.n if self.n else 6.5
        self.tr = {c: traits(m, self.prix.get(c, ())) for c, _, m in self.films}
        self.loo, self.mae, self.mae_base, self.biais, self.a_demi, self.a_un = {}, None, None, 0.0, None, None
        if self.n < 3:
            self.beta, self.cols = [], []
            return
        # ---- étape 1 : le public seul (pour les « restes » de chaque film)
        self.num_moy, self.num_sd = None, None
        NUM = [self._numeriques(m) for _, _, m in self.films]
        p = len(NUM[0])
        self.num_moy = [sum(x[i] for x in NUM) / self.n for i in range(p)]
        self.num_sd = [max(1e-6, math.sqrt(sum((x[i] - self.num_moy[i]) ** 2 for x in NUM) / self.n)) for i in range(p)]
        Z = [[(x[i] - self.num_moy[i]) / self.num_sd[i] for i in range(p)] for x in NUM]
        yc = [v - self.mu for v in self.y]
        self.beta_a, _, loo_a = _ridge(Z, yc, [1.0, 5.0, 20.0, 60.0])
        self.reste = {c: yc[k] - sum(b * z for b, z in zip(self.beta_a, Z[k])) for k, c in enumerate(self.cles)}
        self.loo_public = {c: self.mu + loo_a[k] for k, c in enumerate(self.cles)}
        # ---- étape 2 : effets des traits (sur les restes)
        self.S, self.W, self.N = {}, {}, {}
        for c in self.cles:
            r = self.reste[c]
            for fam, i, w in self.tr[c]:
                k = (fam, i)
                self.S[k] = self.S.get(k, 0.0) + w * r
                self.W[k] = self.W.get(k, 0.0) + w
                self.N[k] = self.N.get(k, 0) + 1
        # ---- tes notes détaillées : écart de chaque critère à ta moyenne de ce critère
        par_crit = {}
        for c in self.cles:
            for cr, v in (self.details.get(c) or {}).items():
                if cr in CRITERES and isinstance(v, (int, float)) and v > 0:
                    par_crit.setdefault(cr, []).append((c, float(v)))
        self.crit_moy = {cr: sum(v for _, v in l) / len(l) for cr, l in par_crit.items() if len(l) >= 12}
        self.CS, self.CW = {}, {}
        for cr, moy in self.crit_moy.items():
            fams = CRITERES[cr]
            for c, v in par_crit[cr]:
                d = v - moy
                for fam, i, w in self.tr.get(c, ()):
                    if fam in fams:
                        k = (cr, fam, i)
                        self.CS[k] = self.CS.get(k, 0.0) + w * d
                        self.CW[k] = self.CW.get(k, 0.0) + w
        # ---- les films qui se ressemblent : index inversé des traits, les traits rares pèsent plus
        self.idf = {}
        for k, n in self.N.items():
            if k[0] in FAM_KNN and n <= max(25, 0.25 * self.n):
                self.idf[k] = FAM_KNN[k[0]] * math.log(1 + self.n / n)
        self.post = {}
        for c in self.cles:
            for fam, i, w in self.tr[c]:
                if (fam, i) in self.idf:
                    self.post.setdefault((fam, i), []).append((c, w))
        # ---- tes amis : pour chacun, à quel point son avis prédit le tien (au-delà du public)
        self.amis_k = {}
        for a, e in self.amis.items():
            nts = e.get("notes") or {}
            com = [(c, nts[c]) for c in self.cles if c in nts]
            if len(com) < 5:
                continue
            moy_a = sum(nts.values()) / len(nts)
            sgg = sum((f - moy_a) ** 2 for _, f in com)
            sgr = sum((f - moy_a) * self.reste[c] for c, f in com)
            self.amis_k[a] = {"moy": moy_a, "sgg": sgg, "sgr": sgr, "n": len(com), "nom": e.get("nom") or a, "notes": nts}
        # ---- étape 3 : tous les signaux, appris ensemble
        self.cols = self._colonnes()
        X = [self._signaux(c, m, self.tr[c], exclure=c) for c, _, m in self.films]
        q = len(self.cols)
        self.x_moy = [sum(x[i] for x in X) / self.n for i in range(q)]
        self.x_sd = [max(1e-6, math.sqrt(sum((x[i] - self.x_moy[i]) ** 2 for x in X) / self.n)) for i in range(q)]
        Zx = [[(x[i] - self.x_moy[i]) / self.x_sd[i] for i in range(q)] for x in X]
        lams = [2.0, 8.0, 25.0, 80.0] if self.n >= 40 else [25.0, 80.0, 200.0]
        self.beta, self.lam, loo = _ridge(Zx, yc, lams)
        self.loo = {c: self._borne(self.mu + loo[k]) for k, c in enumerate(self.cles)}
        ec = [abs(self.loo[c] - n) for c, n, _ in self.films]
        self.mae = sum(ec) / len(ec)
        self.mae_base = sum(abs(self._borne(self.loo_public[c]) - n) for c, n, _ in self.films) / self.n
        self.biais = sum(self.loo[c] - n for c, n, _ in self.films) / self.n
        self.a_demi = sum(1 for e in ec if e <= 0.5) / len(ec)
        self.a_un = sum(1 for e in ec if e <= 1.0) / len(ec)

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
        cols += [("crit", cr) for cr in self.crit_moy]
        cols += [("knn", "reste"), ("knn", "masse")]
        if self.amis_k:
            cols += [("amis", "reste"), ("amis", "nb")]
        return cols

    def _effet(self, k, sans=None):
        fam = k[0]
        mini, kk, _ = FAMILLES[fam]
        n, s, w = self.N.get(k, 0), self.S.get(k, 0.0), self.W.get(k, 0.0)
        if sans is not None:
            n, s, w = n - 1, s - sans[1] * sans[0], w - sans[0]
        if n < mini or w <= 0:
            return None
        return s / (w + kk), n, w / (w + kk)

    def _familles(self, tr, exclure=None):
        """{famille: [(id, effet, n, confiance·poids)]} (sans le film « exclure »)."""
        r_ex = self.reste.get(exclure) if exclure else None
        res = {}
        for fam, i, w in tr:
            e = self._effet((fam, i), (w, r_ex) if r_ex is not None else None)
            if e:
                res.setdefault(fam, []).append((i, e[0], e[1], e[2] * w))
        return res

    def _crit(self, tr, exclure=None):
        """{critère: (écart attendu, [(famille, id, contribution)])} d'après tes notes détaillées."""
        res = {}
        det_ex = self.details.get(exclure) or {} if exclure else {}
        for cr, moy in self.crit_moy.items():
            fams = CRITERES[cr]
            tot, poids, parts = 0.0, 0.0, []
            for fam, i, w in tr:
                if fam not in fams:
                    continue
                k = (cr, fam, i)
                s, ww = self.CS.get(k, 0.0), self.CW.get(k, 0.0)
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

    def _voisins(self, tr, exclure=None, k=20):
        sim = {}
        for fam, i, w in tr:
            idf = self.idf.get((fam, i))
            if not idf:
                continue
            for c, w2 in self.post.get((fam, i), ()):
                if c != exclure:
                    sim[c] = sim.get(c, 0.0) + idf * min(w, w2)
        return sorted(sim.items(), key=lambda x: -x[1])[:k]

    def _amis(self, cle, exclure=None):
        parts = []
        for a, e in self.amis_k.items():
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
            kk = sgr / (sgg + 8.0)
            conf = n / (n + 10.0)
            parts.append((a, f, kk * g, conf))
        return parts

    def _signaux(self, cle, m, tr, exclure=None, detail=False):
        num = self._numeriques(m)
        fams = self._familles(tr, exclure)
        x = list(num)
        for f in FAMILLES:
            l = fams.get(f)
            x.append(sum(e * cw for _, e, _, cw in l) / sum(cw for _, _, _, cw in l) if l else 0.0)
        crit = self._crit(tr, exclure) if self.crit_moy else {}
        x += [crit[cr][0] if cr in crit else 0.0 for cr in self.crit_moy]
        vois = self._voisins(tr, exclure)
        masse = sum(s for _, s in vois)
        x.append(sum(s * self.reste[c] for c, s in vois) / (masse + 4.0) if vois else 0.0)
        x.append(math.log1p(masse))
        am = []
        if self.amis_k:
            am = self._amis(cle, exclure) if cle else []
            x.append(sum(v * cf for _, _, v, cf in am) / sum(cf for _, _, _, cf in am) if am else 0.0)
            x.append(float(len(am)))
        if detail:
            return x, fams, crit, vois, am
        return x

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
        ex = cle if cle in self.reste else None          # un titre noté : prédit sans sa propre note (pas de triche)
        x, fams, crit, vois, am = self._signaux(cle, m, tr, exclure=ex, detail=True)
        z = [(v - mo) / sd for v, mo, sd in zip(x, self.x_moy, self.x_sd)]
        contrib = [b * zz for b, zz in zip(self.beta, z)]
        p = self._borne(self.mu + sum(contrib))
        if not detail:
            return round(p, 1)
        # le « pourquoi » : chaque signal ramené en points, et réparti sur les personnes / thèmes / films qui le portent
        pq = []
        groupes = {}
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
            elif typ == "amis" and nom == "reste":
                if abs(c) >= 0.04 and am:
                    tot = sum(abs(v) * cf for _, _, v, cf in am) or 1
                    for a, f, v, cf in sorted(am, key=lambda t: -abs(t[2]) * t[3])[:3]:
                        pq.append({"famille": "ami", "id": a, "nom": self.amis_k[a]["nom"], "note": f, "c": round(c * abs(v) * cf / tot, 2)})
            elif typ in ("knn", "amis"):
                groupes["confiance"] = groupes.get("confiance", 0.0) + c
        # une personne qui apparaît dans plusieurs familles (réalisateur et scénariste…) : une seule ligne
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
        pq = autres + [dict(e, c=round(e["c"], 2)) for e in fusion.values() if abs(e["c"]) >= 0.04]
        base = self.mu + groupes.pop("public", 0.0)
        for g, c in groupes.items():
            if abs(c) >= 0.05 and g != "confiance":
                pq.append({"famille": g, "id": "", "c": round(c, 2)})
        # la durée : la tranche et l'effet continu ne font qu'une ligne
        du = [d for d in pq if d["famille"] == "duree"]
        if len(du) > 1:
            pq = [d for d in pq if d["famille"] != "duree"] + [{"famille": "duree", "id": next((d["id"] for d in du if d["id"]), ""), "c": round(sum(d["c"] for d in du), 2), "n": max(d.get("n", 0) for d in du)}]
        pq = [d for d in pq if abs(d["c"]) >= 0.04]
        pq.sort(key=lambda d: -abs(d["c"]))
        return {"pred": round(p, 1), "base": round(self._borne(base), 1), "public": public(m), "pourquoi": pq[:10],
                "voisins": [{"cle": c, "note": dict(zip(self.cles, self.y)).get(c)} for c, _ in vois[:4]]}

    def personnes_aimees(self, mini=3, nb=40):
        """Les personnes vues au moins « mini » fois dont l'effet est le plus positif (pour Découvrir)."""
        l = []
        for k, n in self.N.items():
            if k[0] in PERSONNES and k[0] != "pers" and n >= mini:
                e = self._effet(k)
                if e and e[0] > 0:
                    l.append((e[0] * e[2], k, n))
        return sorted(l, reverse=True)[:nb]

    def resume(self):
        poids = {}
        if self.beta:
            for (typ, nom), b in zip(self.cols, self.beta):
                g = self.LIB_NUM[nom] if typ == "num" else nom if typ == "fam" else typ
                poids[g] = round(poids.get(g, 0.0) + abs(b), 3)
        return {"n": self.n, "mae": round(self.mae, 2) if self.mae is not None else None,
                "mae_base": round(self.mae_base, 2) if self.mae_base is not None else None,
                "biais": round(self.biais, 2), "a_demi": self.a_demi, "a_un": self.a_un, "poids": poids,
                "criteres": sorted(self.crit_moy), "amis": len(self.amis_k), "lambda": getattr(self, "lam", None)}


if __name__ == "__main__":     # essai à la main
    import random
    import time
    random.seed(1)
    metas, notes, details = {}, {}, {}
    for i in range(1500):
        real = random.randrange(150)
        m = {"k": f"m:{i}", "ir": round(random.uniform(5, 9), 1), "re": [real], "g": [random.choice([18, 35, 878, 27])], "a": random.randrange(1950, 2025),
             "ca": random.sample(range(1000, 1400), 8), "mc": random.sample(range(5000, 5600), 12), "eq": {"image": [real + 3000], "musique": [random.randrange(4000, 4080)]}, "r": random.randrange(80, 180)}
        metas[m["k"]] = m
        notes[m["k"]] = max(0.5, min(10, round((m["ir"] + (1.5 if real < 20 else 0) - (0.7 if 27 in m["g"] else 0) + random.gauss(0, .7)) * 2) / 2))
        if random.random() < .3:
            details[m["k"]] = {"image": min(10, notes[m["k"]] + (1 if real < 20 else 0)), "musique": notes[m["k"]]}
    t = time.time()
    mo = Modele(notes, metas, details)
    print(round(time.time() - t, 2), "s", mo.resume())
    print(mo.predire({"k": "m:x", "ir": 7, "re": [1], "g": [27], "a": 1995, "eq": {"image": [3001]}}, detail=True))
