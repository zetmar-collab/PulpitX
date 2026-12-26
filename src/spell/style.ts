import { coveredRanges, type Lang } from "./text";

/** Uwaga stylistyczna. `original` musi nadal stać na `index`, żeby poprawka się zastosowała. */
export type StyleIssue = {
  index: number;
  original: string;
  replacement?: string;
  message: string;
};

const LETTER = "\\p{L}\\p{M}";

// Spójniki, przed którymi w polszczyźnie zwykle stoi przecinek.
const CONJUNCTIONS = [
  "że",
  "żeby",
  "aby",
  "ponieważ",
  "gdyż",
  "który",
  "która",
  "które",
  "którego",
  "której",
  "których",
  "którym",
  "którymi",
  "którzy",
  "ale",
  "lecz",
];

// Słowa tworzące ze spójnikiem całość („mimo że”, „i że”) — wtedy przecinka nie wstawiamy między nie.
const COMPOUND = new Set([
  "mimo",
  "pomimo",
  "chyba",
  "tak",
  "tyle",
  "zwłaszcza",
  "tylko",
  "dlatego",
  "i",
  "oraz",
  "albo",
  "lub",
  "czy",
  "a",
  "ale",
  "bo",
  "niż",
  "jak",
  "aż",
  "to",
  "przy",
  "w",
  "z",
  "o",
  "na",
  "do",
  "od",
  "po",
  "dla",
  "przez",
  "bez",
  "nad",
  "pod",
  "przed",
  "za",
  "u",
  "we",
  "ze",
  "ku",
  "między",
  "pomiędzy",
  "wśród",
  "dzięki",
  "według",
  "wobec",
  "około",
  "poprzez",
  "nie",
  "no",
  "jeszcze",
  "nawet",
  "właśnie",
  "jedynie",
  // „pale ale” to piwo, nie spójnik.
  "pale",
  "ginger",
]);

const ABBREVIATIONS = new Set([
  "np",
  "itp",
  "itd",
  "tzn",
  "tj",
  "in",
  "ok",
  "ul",
  "nr",
  "wg",
  "godz",
  "r",
  "w",
  "zob",
  "prof",
  "dr",
  "mgr",
  "inż",
  "tzw",
  "pt",
  "ds",
  "br",
  "ang",
  "pol",
  "św",
  "al",
  "pl",
  "im",
  "tel",
  "min",
  "max",
  "vs",
  "etc",
]);

export type StyleOptions = {
  lang?: Lang;
  /** Pozycja kursora: spacji, którą właśnie wpisano, nie zgłaszamy. */
  cursor?: number | null;
  limit?: number;
};

type Context = { lang: Lang; cursor: number | null; covered: (index: number) => boolean };
type Rule = (text: string, context: Context) => StyleIssue[];

// „na temat której”, „w trakcie którego”: przecinek stoi przed całym wyrażeniem, nie przed „który”.
const BEFORE_WHICH =
  /(?:^|[^\p{L}])(?:na temat|na podstawie|na rzecz|na czele|na mocy|w czasie|w trakcie|w ciągu|w celu|w ramach|w wyniku|w imieniu|w sprawie|w przypadku|w obronie|w skład|w zależności od|w stosunku do|z powodu|z pomocą|za pomocą|przy pomocy|pod względem|ze względu na)$/iu;

const POLISH = /[ąćęłńóśźż]|(?<!\p{L})(?:się|nie|jest|w|z|na|jak|czy)(?!\p{L})/iu;

/** Zdanie, w którym stoi dany indeks. */
function sentenceAt(text: string, index: number): string {
  const start = Math.max(...[".", "!", "?", "\n"].map((mark) => text.lastIndexOf(mark, index - 1))) + 1;
  const rest = text.slice(index).search(/[.!?\n]/);
  return text.slice(start, rest < 0 ? undefined : index + rest);
}

function each(text: string, pattern: RegExp, make: (match: RegExpMatchArray) => StyleIssue | null): StyleIssue[] {
  const out: StyleIssue[] = [];
  for (const match of text.matchAll(pattern)) {
    const issue = make(match);
    if (issue) out.push(issue);
  }
  return out;
}

const doubleSpace: Rule = (text) =>
  each(text, /(?<=\S)[ \t]{2,}(?=\S)/g, (m) => ({
    index: m.index ?? 0,
    original: m[0],
    replacement: " ",
    message: "Podwójna spacja.",
  }));

const spaceBeforePunctuation: Rule = (text) =>
  each(text, new RegExp(`(?<=[${LETTER}\\d])[ \\t]+([,.!?;:])(?=\\s|$)`, "gu"), (m) => ({
    index: m.index ?? 0,
    original: m[0],
    replacement: m[1],
    message: "Spacja przed znakiem interpunkcyjnym.",
  }));

const missingSpaceAfter: Rule = (text) => [
  ...each(text, new RegExp(`(?<=[${LETTER}])([,;!?])(?=[${LETTER}])`, "gu"), (m) => ({
    index: m.index ?? 0,
    original: m[0],
    replacement: `${m[1]} `,
    message: `Brak spacji po „${m[1]}”.`,
  })),
  ...each(text, /(?<=\p{Ll}{2})\.(?=\p{Lu}\p{Ll})/gu, (m) => ({
    index: m.index ?? 0,
    original: m[0],
    replacement: ". ",
    message: "Brak spacji po kropce.",
  })),
];

const repeatedWord: Rule = (text) =>
  each(text, new RegExp(`(?<![${LETTER}])([${LETTER}]+)\\s+\\1(?![${LETTER}])`, "giu"), (m) => ({
    index: m.index ?? 0,
    original: m[0],
    replacement: m[1],
    message: `Powtórzone słowo „${m[1]}”.`,
  }));

const repeatedMarks: Rule = (text) =>
  each(text, /([!?])\1+/g, (m) => ({
    index: m.index ?? 0,
    original: m[0],
    replacement: m[1],
    message: m[1] === "!" ? "Kilka wykrzykników z rzędu." : "Kilka znaków zapytania z rzędu.",
  }));

const trailingSpace: Rule = (text, { cursor }) =>
  each(text, /(?<=\S)[ \t]+$/gm, (m) => {
    const index = m.index ?? 0;
    if (cursor !== null && cursor > index && cursor <= index + m[0].length) return null;
    return { index, original: m[0], replacement: "", message: "Spacja na końcu linii." };
  });

const lowercaseSentence: Rule = (text, { covered }) =>
  each(text, new RegExp(`([${LETTER}\\d]*)([.!?])([ \\t]+)(\\p{Ll})`, "gu"), (m) => {
    const before = m[1].toLocaleLowerCase("pl");
    const index = (m.index ?? 0) + m[1].length;
    if (m[2] === "." && (ABBREVIATIONS.has(before) || /^\d+$/.test(before) || text[index - 1] === ".")) return null;
    if (text.slice(Math.max(0, index - 2), index + 1).includes("..")) return null;
    // Link albo konto na początku zdania oraz nazwy typu „iPhone” zostają bez zmian.
    const letterAt = index + m[2].length + m[3].length;
    if (covered(letterAt) || /^\p{Ll}+\p{Lu}/u.test(text.slice(letterAt))) return null;
    return {
      index,
      original: `${m[2]}${m[3]}${m[4]}`,
      replacement: `${m[2]}${m[3]}${m[4].toLocaleUpperCase("pl")}`,
      message: "Zdanie zaczyna się małą literą.",
    };
  });

const missingComma: Rule = (text, { lang }) => {
  if (lang === "en") return [];
  return each(
    text,
    new RegExp(`([${LETTER}]+)([ \\t]+)(${CONJUNCTIONS.join("|")})(?![${LETTER}])`, "giu"),
    (m) => {
      const previous = m[1].toLocaleLowerCase("pl");
      const conj = m[3].toLocaleLowerCase("pl");
      if (COMPOUND.has(previous) || CONJUNCTIONS.includes(previous)) return null;
      const index = (m.index ?? 0) + m[1].length;
      if (conj.startsWith("któr") && BEFORE_WHICH.test(text.slice(Math.max(0, index - 40), index))) return null;
      if (lang === "both" && !POLISH.test(sentenceAt(text, index + m[2].length))) return null;
      return {
        index,
        original: `${m[2]}${m[3]}`,
        replacement: `,${m[2]}${m[3]}`,
        message: `Przed „${conj}” zwykle stawia się przecinek.`,
      };
    },
  );
};

const RULES: Rule[] = [
  doubleSpace,
  spaceBeforePunctuation,
  missingSpaceAfter,
  repeatedWord,
  repeatedMarks,
  trailingSpace,
  lowercaseSentence,
  missingComma,
];

/** Proste, lokalne reguły stylu i interpunkcji. To podpowiedzi, nie pełna korekta gramatyczna. */
export function styleIssues(text: string, { lang = "pl", cursor = null, limit = 20 }: StyleOptions = {}): StyleIssue[] {
  if (!text.trim()) return [];
  const ranges = coveredRanges(text);
  const covered = (index: number) => ranges.some(([start, end]) => index >= start && index < end);
  const context: Context = { lang, cursor, covered };
  const seen = new Set<string>();
  return RULES.flatMap((rule) => rule(text, context))
    .filter((issue) => !covered(issue.index))
    .sort((a, b) => a.index - b.index)
    .filter((issue) => {
      const key = `${issue.index}:${issue.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

export function styleKey(issue: StyleIssue): string {
  return `${issue.message}|${issue.original.toLocaleLowerCase("pl")}`;
}
