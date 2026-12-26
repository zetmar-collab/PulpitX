import { useEffect, useState } from "react";
import type { DictionaryState } from "../components/ProofPanel";
import { errorText } from "../errors";
import { checkSpelling, suggestFor, warmSpellcheck } from "../spell/client";
import type { Issue, Lang } from "../spell/text";

const CHECK_DELAY_MS = 220;

export function useSpelling(text: string, lang: Lang, known: ReadonlySet<string>, onError: (message: string) => void) {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [dictionary, setDictionary] = useState<DictionaryState>("loading");
  const [dictionaryError, setDictionaryError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    warmSpellcheck()
      .then(() => {
        if (alive) setDictionary("ready");
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setDictionary("error");
        setDictionaryError(errorText(error, "Słownik się nie załadował. Możesz pisać, ale bez podpowiedzi."));
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (dictionary !== "ready") return;
    let alive = true;
    const run = async () => {
      let found: Issue[];
      try {
        found = await checkSpelling(text, lang, known);
      } catch {
        if (alive) onError("Nie udało się sprawdzić tego tekstu.");
        return;
      }
      if (!alive) return;
      setIssues(found);
      // Podpowiedzi po jednym słowie: po zmianie tekstu stare sprawdzanie od razu się kończy.
      for (const word of new Set(found.filter((issue) => issue.pending).map((issue) => issue.word))) {
        const suggestions = await suggestFor(word, lang).catch(() => []);
        if (!alive) return;
        setIssues((current) => current.map((item) => (item.word === word ? { ...item, suggestions, pending: false } : item)));
      }
    };
    const timer = window.setTimeout(() => void run(), CHECK_DELAY_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [text, lang, known, dictionary, onError]);

  function retry() {
    setDictionary("loading");
    setAttempt((n) => n + 1);
  }

  return { issues, setIssues, dictionary, dictionaryError, retry };
}
