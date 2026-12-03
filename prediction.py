"""Note prédite : ce que tu mettrais probablement à un film que tu n'as pas vu.

1. Une base : ta note suit en partie la note du public (IMDb, sinon TMDB). On ajuste « ta note ≈ a + b × public » sur
   tes films notés (si tu notes plus sévèrement que IMDb, la base le sait).
2. Ce que la base n'explique pas (le « reste » de chaque film) est réparti sur ses traits : réalisateur, scénariste,
   acteurs, compositeur, chef op, monteur, genres, décennie, pays, langue, mots-clés, société, saga. L'effet d'un trait
   est la moyenne de ses restes, tirée vers 0 tant qu'il y a peu de films (une personne vue une seule fois ne compte pas).
3. Chaque famille de traits a un poids, appris sur tes notes en « laissant un film de côté » : pour chaque film noté,
   on calcule ce qu'on aurait prédit sans lui, et on choisit les poids qui se trompent le moins. Ces mêmes prédictions
   « sans lui » donnent la fiabilité (écart moyen) et le « Silencio t'avait prédit… ».
"""
import math

# famille : (films minimum pour compter, rétrécissement vers 0, traits gardés par film)
FAMILLES = {
    "real": (2, 1.5, 3), "scen": (2, 2.5, 3), "acteur": (2, 3.0, 6), "musique": (2, 3.0, 2), "image": (2, 3.0, 2),
    "montage": (2, 3.5, 2), "genre": (3, 6.0, 4), "decennie": (3, 6.0, 1), "pays": (3, 6.0, 2), "langue": (3, 6.0, 1),
    "motcle": (3, 5.0, 15), "societe": (3, 5.0, 3), "saga": (1, 1.0, 1),
}
ORDRE = list(FAMILLES)
PERSONNES = {"real", "scen", "acteur", "musique", "image", "montage"}


def traits(m):
    eq = m.get("eq") or {}
    t = []
    for fam, ids in (("real", m.get("re") or eq.get("real") or eq.get("createur") or []), ("scen", eq.get("scen") or []),
                     ("acteur", m.get("ca") or []), ("musique", eq.get("musique") or []), ("image", eq.get("image") or []),
                     ("montage", eq.get("montage") or []), ("genre", m.get("g") or []), ("pays", m.get("p") or []),
                     ("motcle", m.get("mc") or []), ("societe", m.get("so") or [])):
        t += [(fam, str(i)) for i in ids[:FAMILLES[fam][2]]]
    if m.get("a"):
        t.append(("decennie", str(m["a"] // 10 * 10)))
    if m.get("l"):
        t.append(("langue", m["l"]))
    if m.get("col"):
        t.append(("saga", str(m["col"])))
    return list(dict.fromkeys(t))


def public(m):
    """La note du public sur 10 : IMDb, sinon TMDB (assez de votes), sinon rien."""
    if m.get("ir"):
        return float(m["ir"])
    if (m.get("nv") or 0) >= 50 and m.get("vt"):
        return float(m["vt"])
    return None


def _resoudre(A, b):
    """Système linéaire (petit) par élimination de Gauss avec pivot."""
    n = len(b)
    M = [list(A[i]) + [b[i]] for i in range(n)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        if abs(M[p][c]) < 1e-12:
            continue
        M[c], M[p] = M[p], M[c]
        for r in range(n):
            if r != c and M[r][c]:
                f = M[r][c] / M[c][c]
                M[r] = [x - f * y for x, y in zip(M[r], M[c])]
    return [M[i][n] / M[i][i] if abs(M[i][i]) > 1e-12 else 0.0 for i in range(n)]


class Modele:
    def __init__(self, notes, metas):
        """notes : {clé: note sur 10} ; metas : {clé: fiche compacte (avec ir si connue)}."""
        self.films = [(c, float(n), metas[c]) for c, n in notes.items() if n is not None and metas.get(c)]
        self.n = len(self.films)
        toutes = [n for _, n, _ in self.films]
        self.mu = sum(toutes) / len(toutes) if toutes else 6.5
        # 1. la base « ta note ≈ a + b × public »
        xy = [(public(m), n) for _, n, m in self.films if public(m) is not None]
        self.a, self.b = self.mu, 0.0
        if len(xy) >= 8:
            mx = sum(x for x, _ in xy) / len(xy)
            my = sum(y for _, y in xy) / len(xy)
            vx = sum((x - mx) ** 2 for x, _ in xy)
            b = sum((x - mx) * (y - my) for x, y in xy) / vx if vx > 1e-9 else 0.0
            b = min(1.5, max(0.2, b * len(xy) / (len(xy) + 10) + 0.6 * 10 / (len(xy) + 10)))   # tiré vers 0,6
            self.a, self.b = my - b * mx, b
        sans = [n for _, n, m in self.films if public(m) is None]
        self.mu_sans = (sum(sans) + self.mu * 5) / (len(sans) + 5)
        # 2. les restes et les effets des traits
        self.reste, self.traits = {}, {}
        self.S, self.N = {}, {}
        for c, n, m in self.films:
            r = n - self.base(m)
            self.reste[c] = r
            self.traits[c] = traits(m)
            for f in self.traits[c]:
                self.S[f] = self.S.get(f, 0.0) + r
                self.N[f] = self.N.get(f, 0) + 1
        # 3. les poids des familles, en laissant chaque film de côté
        self.w = {f: 0.5 for f in ORDRE}          # a priori, tant qu'il y a trop peu de notes pour apprendre
        if self.n >= 15:
            X = [self._signaux(self.traits[c], self.reste[c]) for c, _, _ in self.films]
            y = [self.reste[c] for c, _, _ in self.films]
            k = len(ORDRE)
            lam = 0.02 * self.n + 1
            A = [[sum(x[i] * x[j] for x in X) + (lam if i == j else 0) for j in range(k)] for i in range(k)]
            bb = [sum(x[i] * yy for x, yy in zip(X, y)) + lam * 0.5 for i in range(k)]   # a priori : poids 0,5
            w = _resoudre(A, bb)
            self.w = {f: min(2.0, max(0.0, w[i])) for i, f in enumerate(ORDRE)}
        # fiabilité : ce qu'on aurait prédit pour chaque film sans lui
        self.loo = {}
        for c, n, m in self.films:
            self.loo[c] = self._predire(m, self.traits[c], self.reste[c])[0]
        ecarts = [abs(self.loo[c] - n) for c, n, _ in self.films]
        ecarts_base = [abs(self._borne(self.base(m)) - n) for _, n, m in self.films]
        self.mae = sum(ecarts) / len(ecarts) if ecarts else None
        self.mae_base = sum(ecarts_base) / len(ecarts_base) if ecarts_base else None
        self.biais = sum(self.loo[c] - n for c, n, _ in self.films) / self.n if self.n else 0.0
        self.a_demi = sum(1 for e in ecarts if e <= 0.5) / len(ecarts) if ecarts else None
        self.a_un = sum(1 for e in ecarts if e <= 1.0) / len(ecarts) if ecarts else None

    def base(self, m):
        p = public(m)
        return self.a + self.b * p if p is not None else self.mu_sans

    @staticmethod
    def _borne(v):
        return min(10.0, max(0.5, v))

    def effet(self, f, sans=None):
        mini, k, _ = FAMILLES[f[0]]
        n, s = self.N.get(f, 0), self.S.get(f, 0.0)
        if sans is not None and n:
            n, s = n - 1, s - sans
        if n < mini:
            return None, n
        return s / (n + k), n

    def _par_famille(self, tr, sans=None):
        fams = {}
        for f in tr:
            e, n = self.effet(f, sans)
            if e is not None:
                fams.setdefault(f[0], []).append((f, e, n))
        return fams

    def _signaux(self, tr, sans=None):
        fams = self._par_famille(tr, sans)
        return [sum(e for _, e, _ in fams[f]) / len(fams[f]) if f in fams else 0.0 for f in ORDRE]

    def _predire(self, m, tr, sans=None):
        fams = self._par_famille(tr, sans)
        b = self.base(m)
        contribs = []
        for fam, l in fams.items():
            for f, e, n in l:
                contribs.append((f, self.w[fam] * e / len(l), n))
        return self._borne(b + sum(c for _, c, _ in contribs)), b, contribs

    def predire(self, m, detail=False):
        p, b, contribs = self._predire(m, traits(m))
        if not detail:
            return round(p, 1)
        contribs = sorted((x for x in contribs if abs(x[1]) >= 0.05), key=lambda x: -abs(x[1]))
        return {"pred": round(p, 1), "base": round(self._borne(b), 1), "public": public(m),
                "pourquoi": [{"famille": f[0], "id": f[1], "c": round(c, 2), "n": n} for f, c, n in contribs[:8]]}

    def personnes_aimees(self, mini=3, nb=40):
        """Les personnes vues au moins « mini » fois dont l'effet est le plus positif (pour Découvrir)."""
        l = []
        for f, n in self.N.items():
            if f[0] in PERSONNES and n >= mini:
                e, _ = self.effet(f)
                if e is not None and e > 0:
                    l.append((self.w.get(f[0], 0) * e, f, n))
        return sorted(l, reverse=True)[:nb]

    def resume(self):
        return {"n": self.n, "mae": round(self.mae, 2) if self.mae is not None else None,
                "mae_base": round(self.mae_base, 2) if self.mae_base is not None else None,
                "biais": round(self.biais, 2), "a_demi": self.a_demi, "a_un": self.a_un,
                "poids": {f: round(v, 2) for f, v in self.w.items()}, "a": round(self.a, 2), "b": round(self.b, 2)}


def leger(modele, m):
    """Prédiction sans fiche complète (crédits d'une personne, Découvrir) : base + genres + décennie + personne connue."""
    return modele.predire(m)


if __name__ == "__main__":     # petit essai à la main
    import random
    random.seed(1)
    metas, notes = {}, {}
    for i in range(200):
        real = random.randrange(10)
        m = {"ir": round(random.uniform(5, 9), 1), "re": [real], "g": [random.choice([18, 35, 878])], "a": random.choice([1970, 1995, 2015])}
        metas[f"m:{i}"] = m
        notes[f"m:{i}"] = max(0.5, min(10, round((m["ir"] + (1.5 if real < 3 else -0.5) + random.gauss(0, .7)) * 2) / 2))
    mo = Modele(notes, metas)
    print(mo.resume())
    print(mo.predire({"ir": 7, "re": [1], "g": [18], "a": 1995}, detail=True))
    _ = math

MINI = 10       # titres notés avant de prédire
