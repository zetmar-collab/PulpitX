import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { AiPanel } from "./components/AiPanel";
import { BackupPanel } from "./components/BackupPanel";
import { ImageBar } from "./components/ImageBar";
import { DraftsPanel } from "./components/DraftsPanel";
import { PersonalPanel, SnippetsPanel } from "./components/Library";
import { PlanPanel } from "./components/PlanPanel";
import { PreviewPanel } from "./components/PreviewPanel";
import { ProofPanel } from "./components/ProofPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { Splitter } from "./components/Splitter";
import { ThreadPanel } from "./components/ThreadPanel";
import { formatDate, preview } from "./components/format";
import {
  MIN_STAGE,
  exportBackup,
  insertIntoX,
  openInBrowser,
  runningOnDesktop,
  setCloseToTray,
  type InsertMode,
  type InsertStatus,
} from "./desktop";
import { errorText } from "./errors";
import { useAutoBackup } from "./hooks/useAutoBackup";
import { useImageUrls } from "./hooks/useImageUrls";
import { useReminders } from "./hooks/useReminders";
import { useSaveGuard, useSaved } from "./hooks/useSaved";
import { useSpelling } from "./hooks/useSpelling";
import { useTimeline } from "./hooks/useTimeline";
import { MAX_IMAGES, getImage, imageProblem, pruneImages, putImage, toMedia } from "./images";
import { styleIssues, styleKey, type StyleIssue } from "./spell/style";
import { applySuggestion, postLength, replaceWordAt, type Issue, type Lang } from "./spell/text";
import * as store from "./storage";
import { wordKey, type Draft, type Snippet } from "./storage";
import { postsLabel, splitThread } from "./thread";
import "./App.css";

const LANGUAGES: { id: Lang; label: string }[] = [
  { id: "pl", label: "Polski" },
  { id: "en", label: "English" },
  { id: "both", label: "Oba" },
];

const UNDO_MS = 10_000;
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

const INSERT_MESSAGES: Record<InsertStatus, string> = {
  inserted: "Wstawiono w pole posta na X. Sprawdź tekst i opublikuj go sam.",
  noimage: "Tekst jest w polu posta na X, ale grafiki nie udało się dodać. Dodaj ją na X ręcznie.",
  busy: "",
  loading: "Strona X jeszcze się wczytuje. Spróbuj za chwilę.",
  missing: "Nie widzę pola posta. Zaloguj się na X albo kliknij „Strona główna X” i spróbuj ponownie.",
};

/** Co przywraca „Cofnij”: poprzedni tekst w edytorze albo poprzednią wersję szkicu. */
type Undo = { label: string } & ({ kind: "text"; previous: string; images: string[]; activeId: string | null } | { kind: "draft"; draft: Draft });

export default function App() {
  const desktop = runningOnDesktop();

  const [text, setText] = useState(store.loadCurrent);
  const [images, setImages] = useState<string[]>(store.loadImages);
  const [lang, setLang] = useState<Lang>(store.loadLang);
  const [personal, setPersonal] = useState<string[]>(store.loadPersonal);
  const [drafts, setDrafts] = useState<Draft[]>(store.loadDrafts);
  const [activeId, setActiveId] = useState<string | null>(store.loadActive);
  const [snippets, setSnippets] = useState<Snippet[]>(store.loadSnippets);
  const plan = useReminders();
  const { reminders } = plan;
  const [limit, setLimit] = useState(store.loadLimit);
  const [tray, setTray] = useState(store.loadTray);
  const [ai, setAi] = useState(store.loadAi);
  // Po wczytaniu powyższych list: czy któryś zapis był uszkodzony.
  const [damaged, setDamaged] = useState(store.hasNewDamage);

  const [ignored, setIgnored] = useState<string[]>([]);
  const [skippedStyle, setSkippedStyle] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [undo, setUndo] = useState<Undo | null>(null);
  const [threadMode, setThreadMode] = useState(false);
  const [numbering, setNumbering] = useState(true);
  const [insertedParts, setInsertedParts] = useState<Record<number, string>>({});
  const [blockedInsert, setBlockedInsert] = useState<{ value: string; index: number | null } | null>(null);
  const [selection, setSelection] = useState("");
  const [cursor, setCursor] = useState<number | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const known = useMemo(() => new Set(personal.map(wordKey)), [personal]);
  const spelling = useSpelling(text, lang, known, setNotice);
  const { issues, setIssues } = spelling;
  const timeline = useTimeline(desktop);

  const visibleIssues = issues.filter((issue) => !ignored.includes(wordKey(issue.word)));
  const style = useMemo(
    () => styleIssues(text, { lang, cursor }).filter((issue) => !skippedStyle.includes(styleKey(issue))),
    [text, lang, cursor, skippedStyle],
  );
  const parts = useMemo(
    () => (threadMode ? splitThread(text, { numbering, limit }) : []),
    [threadMode, text, numbering, limit],
  );
  const inserted = parts.map((part, i) => insertedParts[i] === part);
  const length = useMemo(() => postLength(text), [text]);
  const overLimit = length > limit;
  const imageUrls = useImageUrls(images);
  const empty = !text.trim() && images.length === 0;
  const activeDraft = drafts.find((draft) => draft.id === activeId) ?? null;

  // --- zapis ---
  const { failed: saveFailed, report } = useSaveGuard();
  useSaved("current", text, store.saveCurrent, report);
  useSaved("images", images, store.saveImages, report);
  useSaved("lang", lang, store.saveLang, report);
  useSaved("personal", personal, store.savePersonal, report);
  useSaved("drafts", drafts, store.saveDrafts, report);
  useSaved("active", activeId, store.saveActive, report);
  useSaved("snippets", snippets, store.saveSnippets, report);
  useSaved("reminders", reminders, store.saveReminders, report);
  useSaved("limit", limit, store.saveLimit, report);
  useSaved("tray", tray, store.saveTray, report);
  useSaved("ai", ai, store.saveAi, report);

  const snapshot: store.BackupState = { current: text, lang, drafts, personal, snippets, reminders };
  const latest = useRef(snapshot);
  useEffect(() => {
    latest.current = snapshot;
  });
  useAutoBackup(snapshot, desktop && !damaged, setNotice);

  // Raz po starcie: pliki grafik, których nic już nie używa. Po uszkodzonym zapisie nic nie usuwamy.
  const pruned = useRef(false);
  useEffect(() => {
    if (pruned.current || damaged) return;
    pruned.current = true;
    const used = [...images, ...drafts.flatMap((d) => d.images ?? []), ...reminders.flatMap((r) => r.images ?? [])];
    void pruneImages(new Set(used)).catch(() => {});
  }, [damaged, images, drafts, reminders]);

  const trayFailed = useCallback((error: unknown) => {
    setTray(false);
    setNotice(errorText(error, "Nie udało się włączyć pracy w zasobniku."));
  }, []);
  useEffect(() => {
    if (desktop) setCloseToTray(tray).catch(trayFailed);
  }, [desktop, tray, trayFailed]);

  // --- cofanie ---
  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undo]);

  // --- akcje edytora ---

  /** Chowa bieżący tekst w szkicach, jeśli jeszcze go tam nie ma. */
  function stash() {
    const key = store.contentKey({ text, images });
    if (empty || drafts.some((draft) => store.contentKey(draft) === key)) return;
    const { drafts: next, dropped } = store.addDraft(drafts, text, true, undefined, images);
    setDrafts(next);
    if (dropped > 0) setNotice(`Najstarszy szkic usunięto (limit ${store.MAX_DRAFTS}).`);
  }

  /** Podmienia cały tekst, ale wcześniej chowa obecny jako szkic i pozwala cofnąć. */
  function replaceText(next: string, label: string, nextActive: string | null, nextImages: string[] = []) {
    setActiveId(nextActive);
    if (store.contentKey({ text: next, images: nextImages }) === store.contentKey({ text, images })) return;
    stash();
    if (!empty) setUndo({ kind: "text", previous: text, images, activeId, label });
    setText(next);
    setImages(nextImages);
    setIssues([]);
  }

  function restore() {
    if (!undo) return;
    setUndo(null);
    if (undo.kind === "draft") {
      const { draft } = undo;
      setDrafts((current) =>
        current.some((d) => d.id === draft.id) ? current.map((d) => (d.id === draft.id ? draft : d)) : [draft, ...current],
      );
      setNotice("Przywrócono szkic.");
      return;
    }
    const kept =
      !empty && store.contentKey({ text, images }) !== store.contentKey({ text: undo.previous, images: undo.images });
    if (kept) stash();
    setText(undo.previous);
    setImages(undo.images);
    setActiveId(undo.activeId);
    setIssues([]);
    setNotice(kept ? "Przywrócono poprzedni tekst. Nowszy jest w szkicach." : "Przywrócono poprzedni tekst.");
  }

  async function copyText(value: string, ok = "Skopiowano. Wklej tekst w polu posta na X (Ctrl+V).") {
    if (!value.trim()) {
      setNotice("Najpierw napisz post.");
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setNotice(ok);
    } catch {
      setNotice("Nie udało się skopiować. Zaznacz tekst i użyj Ctrl+C.");
    }
  }

  /** `index` to numer posta w wątku albo null dla pojedynczego posta. */
  async function insert(value: string, index: number | null, forced?: InsertMode) {
    setBlockedInsert(null);
    // W wątku grafiki należą do pierwszego posta.
    const attached = index ? [] : images;
    if (!value.trim() && attached.length === 0) {
      setNotice("Najpierw napisz post.");
      return;
    }
    if (timeline.state !== "ready") {
      setNotice("Widok X nie jest jeszcze otwarty.");
      return;
    }
    try {
      const blobs = await Promise.all(attached.map(getImage));
      if (blobs.some((blob) => !blob)) {
        setNotice("Brakuje pliku grafiki. Usuń ją i dodaj jeszcze raz.");
        return;
      }
      const media = await Promise.all(blobs.filter((blob) => blob !== undefined).map(toMedia));
      const status = await insertIntoX(value, forced ?? (index ? "thread" : "post"), media);
      if (status === "busy") {
        setNotice("");
        setBlockedInsert({ value, index });
        return;
      }
      if ((status === "inserted" || status === "noimage") && index !== null) setInsertedParts((current) => ({ ...current, [index]: value }));
      setNotice(INSERT_MESSAGES[status] ?? INSERT_MESSAGES.missing);
    } catch (error) {
      setNotice(errorText(error, "Nie udało się wstawić tekstu w X."));
    }
  }

  /** Następny niewstawiony post wątku albo pierwszy, gdy wątek dopiero się zaczyna. */
  function insertNext() {
    const next = Math.max(0, inserted.indexOf(false));
    void insert(parts[next] ?? "", next);
  }

  async function addImages(files: File[]) {
    const room = MAX_IMAGES - images.length;
    const problems = files.map(imageProblem);
    const good = files.filter((_, i) => problems[i] === null).slice(0, Math.max(0, room));
    try {
      const ids = await Promise.all(good.map(putImage));
      setImages((current) => [...current, ...ids].slice(0, MAX_IMAGES));
      const problem = problems.find((p) => p !== null);
      const tooMany = files.length - problems.filter((p) => p !== null).length > good.length;
      setNotice(problem ?? (tooMany ? `X przyjmuje najwyżej ${MAX_IMAGES} grafiki w poście.` : ""));
    } catch (error) {
      setNotice(errorText(error, "Nie udało się zapisać grafiki na tym komputerze."));
    }
  }

  function keepDraft(asNew = false) {
    if (empty) {
      setNotice("Pusty szkic nie został zapisany.");
      return;
    }
    let next: Draft[];
    let message: string;
    const updated = activeDraft && !asNew ? store.updateDraft(drafts, activeDraft.id, text, undefined, images) : null;
    if (updated && activeDraft) {
      next = updated;
      message = "Zmiany zapisane w szkicu.";
      if (store.contentKey(activeDraft) !== store.contentKey({ text, images })) setUndo({ kind: "draft", draft: activeDraft, label: "Zapisano nową wersję szkicu." });
    } else {
      const added = store.addDraft(drafts, text, false, undefined, images);
      next = added.drafts;
      setActiveId(added.id);
      message =
        added.dropped > 0
          ? `Szkic zapisany. Najstarszy szkic usunięto (limit ${store.MAX_DRAFTS}).`
          : "Szkic zapisany na tym komputerze.";
    }
    setDrafts(next);
    // Komunikat dopiero po prawdziwym zapisie, żeby nie obiecywać czegoś, co się nie udało.
    setNotice(store.saveDrafts(next) ? message : "Nie udało się zapisać szkicu na dysku. Zrób kopię zapasową.");
  }

  function deleteDraft(draft: Draft) {
    setDrafts(drafts.filter((item) => item.id !== draft.id));
    if (draft.id === activeId) setActiveId(null);
    setUndo({ kind: "draft", draft, label: "Usunięto szkic." });
  }

  function clearText() {
    setNotice("");
    replaceText("", "Wyczyszczono tekst.", null);
    setSkippedStyle([]);
  }

  function addWord(word: string) {
    const key = wordKey(word);
    if (known.has(key)) return;
    setPersonal([...personal, key]);
  }

  function suggest(issue: Issue, suggestion: string) {
    const result = applySuggestion(text, issues, issue, suggestion);
    if (!result) {
      setNotice("Tekst zmienił się od sprawdzenia. Sprawdzam go ponownie…");
      return;
    }
    setText(result.text);
    setIssues(result.issues);
  }

  function fixStyle(issue: StyleIssue) {
    const replacement = issue.replacement ?? issue.original;
    const next = replaceWordAt(text, issue.index, issue.original, replacement);
    if (next === null) {
      setNotice("Tekst zmienił się. Spróbuj jeszcze raz.");
      return;
    }
    const delta = replacement.length - issue.original.length;
    setText(next);
    setIssues((current) =>
      current.map((item) => (item.index > issue.index ? { ...item, index: item.index + delta } : item)),
    );
  }

  function insertSnippet(snippet: Snippet) {
    const el = textarea.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const lead = before && !/\s$/.test(before) ? " " : "";
    const tail = after && !/^\s/.test(after) ? " " : "";
    const head = before + lead + snippet.text;
    setText(head + tail + after);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(head.length, head.length);
    });
  }

  function addSnippet(value: string) {
    const clean = value.trim();
    if (!clean) return;
    if (snippets.some((snippet) => snippet.text === clean)) {
      setNotice("Taki szablon już jest.");
      return;
    }
    if (snippets.length >= store.MAX_SNIPPETS) {
      setNotice(`Masz już ${store.MAX_SNIPPETS} szablonów. Usuń któryś, żeby dodać nowy.`);
      return;
    }
    setSnippets([{ id: store.newId(), text: clean }, ...snippets]);
    setNotice("Szablon zapisany.");
  }

  function addReminder(at: number) {
    if (empty) {
      setNotice("Najpierw napisz post.");
      return;
    }
    if (at <= Date.now()) {
      setNotice("Wybierz godzinę w przyszłości.");
      return;
    }
    plan.add(at, text, images);
    setNotice(`Przypomnę ${formatDate(at)}. Pulpit X musi być wtedy włączony.`);
  }

  // --- kopia zapasowa ---

  async function exportData() {
    const json = JSON.stringify(store.buildBackup(snapshot), null, 2);
    const name = `pulpitx-kopia-${store.fileStamp()}.json`;
    if (!desktop) {
      const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      URL.revokeObjectURL(url);
      setNotice(`Pobrano ${name}.`);
      return;
    }
    try {
      const path = await exportBackup(json, store.fileStamp());
      setNotice(`Kopia zapisana: ${path}`);
    } catch (error) {
      setNotice(errorText(error, "Nie udało się zapisać kopii."));
    }
  }

  function importJson(raw: string) {
    try {
      const theirs = store.parseBackup(raw);
      // Stan z chwili scalania, a nie z chwili kliknięcia: w międzyczasie można było pisać.
      const mine = latest.current;
      const merged = store.mergeBackup(mine, theirs);
      setText(merged.current);
      setDrafts(merged.drafts);
      setPersonal(merged.personal);
      setSnippets(merged.snippets);
      plan.setReminders(merged.reminders);
      const { skipped } = merged;
      const left = [
        skipped.drafts > 0 ? `szkiców: ${skipped.drafts}` : "",
        skipped.snippets > 0 ? `szablonów: ${skipped.snippets}` : "",
      ].filter(Boolean);
      setNotice(
        `Wczytano kopię: szkiców +${merged.drafts.length - mine.drafts.length}, ` +
          `słów +${merged.personal.length - mine.personal.length}, ` +
          `szablonów +${merged.snippets.length - mine.snippets.length}, ` +
          `przypomnień +${merged.reminders.length - mine.reminders.length}.` +
          (left.length > 0 ? ` Nie zmieściło się w limicie: ${left.join(", ")}. Twoje rzeczy zostały bez zmian.` : ""),
      );
    } catch (error) {
      setNotice(errorText(error, "Nie udało się wczytać kopii."));
    }
  }

  async function importData(file: File) {
    if (file.size > MAX_IMPORT_BYTES) {
      setNotice("Plik jest za duży.");
      return;
    }
    try {
      importJson(await file.text());
    } catch (error) {
      setNotice(errorText(error, "Nie udało się wczytać kopii."));
    }
  }

  async function outside() {
    try {
      await openInBrowser();
    } catch (error) {
      setNotice(errorText(error, "Nie udało się otworzyć przeglądarki."));
    }
  }

  const appStyle = { "--sidebar": `${timeline.width}px` } as CSSProperties;

  return (
    <div className="app" style={appStyle}>
      <section className="desk">
        <header className="mast">
          <p className="mark">Pulpit X</p>
          <h1>Post z korektą</h1>
          <p className="lede">
            Piszesz tutaj. Pisownia i styl sprawdzają się lokalnie. Gotowy tekst wstawiasz do X albo kopiujesz, a publikujesz sam.
          </p>
        </header>

        {saveFailed && (
          <div className="alert" role="alert">
            <span>Zapis na tym komputerze się nie udaje, więc zmiany znikną po zamknięciu programu. Zrób kopię zapasową.</span>
            <button type="button" onClick={() => void exportData()}>
              Zapisz kopię teraz
            </button>
          </div>
        )}
        {damaged && (
          <div className="alert" role="alert">
            <span>
              Część zapisanych danych była uszkodzona. Oryginał jest odłożony, a kopie automatyczne wstrzymane, żeby nie nadpisać
              dobrej. W „Kopii zapasowej” możesz przywrócić wcześniejszy dzień.
            </span>
            <button
              type="button"
              onClick={() => {
                store.acknowledgeDamage();
                setDamaged(false);
              }}
            >
              Rozumiem
            </button>
          </div>
        )}
        {plan.unseen.map((reminder) => (
          <div key={reminder.id} className="alert" role="alert">
            <span>
              Pora na post ({formatDate(reminder.at)}): {preview(reminder.text, 60)}
            </span>
            <span className="row-actions">
              <button
                type="button"
                onClick={() => {
                  plan.markSeen(reminder.id);
                  replaceText(reminder.text, "Wczytano post z przypomnienia.", null, reminder.images);
                }}
              >
                Otwórz post
              </button>
              <button type="button" onClick={() => plan.markSeen(reminder.id)}>
                Zamknij
              </button>
            </span>
          </div>
        ))}

        <div className="toolbar">
          <div className="lang" role="group" aria-label="Język słownika">
            {LANGUAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === lang ? "on" : ""}
                aria-pressed={item.id === lang}
                onClick={() => setLang(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="lang" role="group" aria-label="Tryb">
            <button type="button" className={!threadMode ? "on" : ""} aria-pressed={!threadMode} onClick={() => setThreadMode(false)}>
              Post
            </button>
            <button type="button" className={threadMode ? "on" : ""} aria-pressed={threadMode} onClick={() => setThreadMode(true)}>
              Wątek
            </button>
          </div>
        </div>

        <label className="paper">
          <span className="sr">Treść posta</span>
          <textarea
            ref={textarea}
            value={text}
            lang={lang === "en" ? "en" : "pl"}
            spellCheck
            placeholder="O czym chcesz napisać?"
            onChange={(event) => {
              setText(event.target.value);
              setCursor(event.target.selectionStart);
              setNotice("");
              // Pusty edytor to nowy post: kolejny zapis nie może nadpisać wczytanego wcześniej szkicu.
              if (!event.target.value.trim() && images.length === 0) setActiveId(null);
            }}
            onSelect={(event) => {
              const el = event.currentTarget;
              setSelection(el.value.slice(el.selectionStart, el.selectionEnd));
              setCursor(el.selectionStart);
            }}
            onBlur={() => setCursor(null)}
            onPaste={(event) => {
              // Tekst ma pierwszeństwo: Word i przeglądarki dokładają do niego obrazek.
              const files = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
              if (files.length === 0 || event.clipboardData.getData("text/plain")) return;
              event.preventDefault();
              void addImages(files);
            }}
            onKeyDown={(event) => {
              const mod = event.ctrlKey || event.metaKey;
              if (mod && event.key === "Enter") {
                event.preventDefault();
                if (event.shiftKey) {
                  if (threadMode) insertNext();
                  else void insert(text, null);
                }
                else void copyText(threadMode ? (parts[0] ?? "") : text);
              } else if (mod && (event.key === "s" || event.key === "S")) {
                event.preventDefault();
                keepDraft();
              }
            }}
          />
        </label>

        <div className="meter">
          <p className={overLimit && !threadMode ? "count hot" : "count"}>
            {length} / {limit}
            {threadMode && parts.length > 1 ? ` · wątek: ${postsLabel(parts.length)}` : ""}
          </p>
          <p className="hint">
            {overLimit && !threadMode
              ? limit === store.PREMIUM_LIMIT
                ? "Ponad limit konta Premium. Przełącz na „Wątek”, żeby podzielić tekst."
                : "Ponad 280 znaków. Przełącz na „Wątek”, żeby podzielić tekst, albo włącz limit Premium w ustawieniach."
              : "Licznik liczy jak X: link to 23 znaki, emoji 2."}
          </p>
        </div>

        <div className="actions">
          {!threadMode && (
            <button type="button" className="primary" onClick={() => void copyText(text)}>
              Kopiuj post
            </button>
          )}
          {!threadMode && desktop && (
            <button
              type="button"
              className="primary soft"
              onClick={() => void insert(text, null)}
              disabled={timeline.state !== "ready"}
            >
              Wstaw do X
            </button>
          )}
          <button type="button" onClick={() => keepDraft()}>
            {activeDraft ? "Zapisz zmiany w szkicu" : "Zachowaj szkic"}
          </button>
          {activeDraft && (
            <button type="button" onClick={() => keepDraft(true)}>
              Zapisz jako nowy
            </button>
          )}
          <button type="button" onClick={clearText}>
            Wyczyść
          </button>
        </div>

        <ImageBar
          ids={images}
          urls={imageUrls}
          thread={threadMode}
          onAdd={(files) => void addImages(files)}
          onRemove={(id) => setImages(images.filter((item) => item !== id))}
        />

        {blockedInsert && (
          <div className="undo" role="alert">
            <span>
              {blockedInsert.index
                ? "Nie udało się dodać kolejnego posta. Kliknij „+” w oknie posta na X i spróbuj ponownie."
                : "W polu posta na X jest już tekst."}
            </span>
            <span className="row-actions">
              {blockedInsert.index ? (
                <button type="button" onClick={() => void insert(blockedInsert.value, blockedInsert.index)}>
                  Spróbuj ponownie
                </button>
              ) : (
                <button type="button" onClick={() => void insert(blockedInsert.value, blockedInsert.index, "append")}>
                  Dopisz mimo to
                </button>
              )}
              <button type="button" onClick={() => setBlockedInsert(null)}>
                Anuluj
              </button>
            </span>
          </div>
        )}
        {undo && (
          <div className="undo" role="status">
            <span>
              {undo.label}
              {undo.kind === "text" ? " Poprzedni tekst jest też w szkicach." : ""}
            </span>
            <button type="button" onClick={restore}>
              Cofnij
            </button>
          </div>
        )}
        <p className="notice" role="status">
          {notice || (desktop ? "Ctrl+Enter kopiuje, Ctrl+Shift+Enter wstawia do X, Ctrl+S zapisuje szkic." : "Ctrl+Enter kopiuje post.")}
        </p>

        {threadMode && (
          <ThreadPanel
            parts={parts}
            inserted={inserted}
            limit={limit}
            numbering={numbering}
            desktop={desktop && timeline.state === "ready"}
            onNumbering={setNumbering}
            onCopy={(value, label) => void copyText(value, label)}
            onInsert={(index) => void insert(parts[index], index)}
            onRestart={() => setInsertedParts({})}
          />
        )}

        <ProofPanel
          dictionary={spelling.dictionary}
          dictionaryError={spelling.dictionaryError}
          hasText={Boolean(text.trim())}
          issues={visibleIssues}
          style={style}
          onRetry={spelling.retry}
          onIgnore={(issue) => setIgnored((current) => [...current, wordKey(issue.word)])}
          onAdd={(issue) => addWord(issue.word)}
          onSuggest={suggest}
          onStyleFix={fixStyle}
          onStyleSkip={(issue) => setSkippedStyle((current) => [...current, styleKey(issue)])}
        />

        <PreviewPanel posts={threadMode && parts.length > 0 ? parts : empty ? [] : [text]} images={images.flatMap((id) => imageUrls[id] ?? [])} />
        <DraftsPanel
          drafts={drafts}
          activeId={activeId}
          onLoad={(draft) => replaceText(draft.text, "Wczytano szkic.", draft.id, draft.images)}
          onDelete={deleteDraft}
          onChange={(draft) => setDrafts(drafts.map((item) => (item.id === draft.id ? draft : item)))}
        />
        <SnippetsPanel
          snippets={snippets}
          selection={selection}
          onInsert={insertSnippet}
          onAdd={addSnippet}
          onDelete={(snippet) => setSnippets(snippets.filter((item) => item.id !== snippet.id))}
        />
        <PlanPanel
          reminders={reminders}
          hasText={!empty}
          onAdd={addReminder}
          onLoad={(reminder) => replaceText(reminder.text, "Wczytano post z planu.", null, reminder.images)}
          onDelete={(reminder) => plan.remove(reminder.id)}
          onPublished={plan.setPublished}
        />
        {desktop && (
          <AiPanel
            settings={ai}
            text={text}
            limit={limit}
            onSettings={setAi}
            onReplace={(value) => replaceText(value, "Wstawiono propozycję asystenta.", activeId, images)}
            onCopy={(value) => void copyText(value)}
          />
        )}
        <PersonalPanel words={personal} onForget={(word) => setPersonal(personal.filter((item) => item !== word))} />
        <BackupPanel
          desktop={desktop}
          onExport={() => void exportData()}
          onImport={(file) => void importData(file)}
          onRestore={importJson}
          onError={setNotice}
        />
        <SettingsPanel desktop={desktop} limit={limit} tray={tray} onLimit={setLimit} onTray={setTray} onError={setNotice} />

        <div className="site-actions">
          <button type="button" onClick={() => void timeline.home()} disabled={timeline.state === "loading"}>
            Strona główna X
          </button>
          <button type="button" onClick={() => void outside()}>
            Otwórz w przeglądarce
          </button>
        </div>
      </section>

      <Splitter
        width={timeline.width}
        max={Math.max(timeline.width, timeline.windowWidth - MIN_STAGE)}
        onResize={timeline.resize}
        onCommit={timeline.commit}
      />

      <section className="stage">
        {timeline.state === "browser" && (
          <div className="stage-copy">
            <h2>Oś czasu jest w aplikacji</h2>
            <p>Uruchom Pulpit X jako program Windows. Po prawej otworzy się x.com/home, a logowanie zostanie w tej aplikacji.</p>
          </div>
        )}
        {timeline.state === "loading" && (
          <div className="stage-copy">
            <h2>Otwieram X</h2>
            <p>Za chwilę zobaczysz stronę główną. Zaloguj się raz. Sesja zostaje na tym komputerze, w Pulpit X.</p>
          </div>
        )}
        {timeline.state === "error" && (
          <div className="stage-copy">
            <h2>X się nie otworzyło</h2>
            <p>{timeline.error}</p>
            <button type="button" onClick={() => void timeline.home()}>
              Spróbuj ponownie
            </button>
          </div>
        )}
        {timeline.state === "ready" && <div className="stage-live" />}
      </section>
    </div>
  );
}
