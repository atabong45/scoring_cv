// Outils de texte partagés : normalisation, découpage en jetons et en phrases.
// Tout est déterministe et sans dépendance externe.

/** Minuscules, accents retirés, apostrophes et tirets unifiés. Garde la longueur quand c'est possible. */
export function fold(s: string): string {
  // Repli caractère par caractère : la chaîne obtenue a exactement la même longueur que l'entrée,
  // ce qui permet de reporter une position trouvée dans le texte replié sur le texte d'origine.
  return s.replace(/[^\x00-\x7f]|[A-Z]/g, (ch) => {
    if (/[’‘`´]/.test(ch)) return "'";
    if (/[‐‑‒–—―]/.test(ch)) return "-";
    const f = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return f.length === ch.length ? f : ch;
  });
}

/** Espaces multiples et caractères invisibles ramenés à un espace simple. */
export function cleanSpaces(s: string): string {
  return s.replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000\t]/g, " ").replace(/ {2,}/g, " ").trim();
}

export interface Token {
  /** Forme repliée (minuscules, sans accents). */
  norm: string;
  /** Forme d'origine telle qu'écrite. */
  raw: string;
  start: number;
  end: number;
}

// Un jeton est une suite de lettres, chiffres et quelques symboles utiles aux noms techniques
// (c++, c#, .net, node.js, ci/cd, sap fi/co). Les points internes restent dans le jeton.
const TOKEN_RE = /[\p{L}\p{N}][\p{L}\p{N}+#]*(?:[.\/][\p{L}\p{N}][\p{L}\p{N}+#]*)*|\.[\p{L}][\p{L}\p{N}]*/gu;

export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const raw = m[0];
    const start = m.index ?? 0;
    out.push({ raw, norm: fold(raw), start, end: start + raw.length });
  }
  return out;
}

/** Variante qui découpe aussi sur les points et barres (node.js -> node, js) pour la recherche approchée. */
export function words(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}+#]+/u)
    .filter((w) => w.length > 0);
}

export interface Span {
  text: string;
  start: number;
  end: number;
}

/** Découpe en phrases ou en lignes de liste, en gardant les positions. */
/**
 * Découpe en phrases. Un retour à la ligne termine la phrase, sauf quand la ligne suivante
 * commence par une minuscule et que la ligne ne finit pas par une ponctuation forte : c'est
 * alors un simple retour à la ligne dû à une colonne étroite (« … avec la » / « statistique. »).
 */
export function sentences(text: string): Span[] {
  const out: Span[] = [];
  const len = text.length;
  let start = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (t.length >= 2) {
      // Mot coupé en fin de ligne (« Scikit-⏎learn ») : recollé sans espace, trait d'union gardé.
      const joined = t.replace(/(\p{L})-[ \t]*\n[ \t]*(?=\p{Ll})/gu, "$1-").replace(/[ \t]*\n[ \t]*/g, " ");
      out.push({ text: joined, start: start + lead, end: start + lead + t.length });
    }
  };
  for (let i = 0; i < len; i++) {
    const c = text[i]!;
    if ((c === "." || c === "!" || c === "?" || c === ";") && (i + 1 === len || /\s/.test(text[i + 1]!))) {
      push(i + 1);
      start = i + 1;
    } else if ("•▪●◦■".includes(c)) {
      push(i);
      start = i + 1;
    } else if (c === "\n") {
      let p = i - 1;
      while (p >= start && (text[p] === " " || text[p] === "\t")) p--;
      let q = i + 1;
      while (q < len && (text[q] === " " || text[q] === "\t")) q++;
      const soft = p >= start && !/[.:;!?]/.test(text[p]!) && q < len && /\p{Ll}/u.test(text[q]!);
      if (!soft) {
        push(i);
        start = i + 1;
      }
    }
  }
  push(len);
  return out;
}

const FR_STOP = new Set(
  "le la les de des du un une et en au aux pour par sur dans avec sans est sont a ou que qui ce cette ces son sa ses nous vous il elle leur leurs plus ne pas mon ma mes".split(" "),
);
const EN_STOP = new Set(
  "the of and to in for on with at by from is are was were be as an a or that this these those it its our your their my not have has had will".split(" "),
);

export function detectLanguage(text: string): "fr" | "en" | "und" {
  let fr = 0;
  let en = 0;
  for (const w of words(text)) {
    if (FR_STOP.has(w)) fr++;
    if (EN_STOP.has(w)) en++;
  }
  if (fr + en < 5) return "und";
  return fr >= en ? "fr" : "en";
}

export const STOPWORDS = new Set([...FR_STOP, ...EN_STOP]);

/** Distance de Damerau-Levenshtein bornée (renvoie max+1 dès que la borne est dépassée). */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length;
  const m = b.length;
  let prev2 = new Array<number>(m + 1).fill(0);
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = new Array<number>(m + 1).fill(0);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[m]!;
}

export function clamp(x: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, x));
}

export function round(x: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(x * f) / f;
}
