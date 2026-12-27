import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args), isTauri: () => true }));

const { default: App } = await import("./App");

/** Odpowiedzi strony Rust; pojedynczy test może podmienić wybraną komendę. */
let answers: Record<string, (args: Record<string, unknown>) => unknown>;

const editor = () => screen.getByLabelText("Treść posta") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(editor(), { target: { value } });
const calls = (name: string) => invoke.mock.calls.filter(([command]) => command === name).map(([, args]) => args);

async function start() {
  render(<App />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Strona główna X" })).toHaveProperty("disabled", false));
}

beforeEach(() => {
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => {};
  localStorage.clear();
  answers = {
    spell_check: (args) => (args.words as string[]).map((word) => !word.startsWith("krak")),
    spell_suggest: () => ["Kraków"],
    insert_into_x: () => "inserted",
    list_auto_backups: () => [],
    ai_has_key: () => true,
  };
  invoke.mockReset();
  invoke.mockImplementation(async (name: string, args: Record<string, unknown>) => answers[name]?.(args));
});
afterEach(cleanup);

describe("App w programie", () => {
  test("błędne słowo widać od razu, podpowiedzi dochodzą później", async () => {
    let finish: (value: string[]) => void = () => {};
    answers.spell_suggest = () => new Promise<string[]>((resolve) => (finish = resolve));
    await start();
    type("krakuf");
    expect(await screen.findByText("Szukam podpowiedzi…")).toBeTruthy();
    finish(["Kraków"]);
    fireEvent.click(await screen.findByRole("button", { name: "Kraków" }));
    expect(editor().value).toBe("Kraków");
  });

  test("zajęte pole na X: nic nie jest dopisywane bez zgody", async () => {
    answers.insert_into_x = ({ mode }) => (mode === "append" ? "inserted" : "busy");
    await start();
    type("post");
    fireEvent.click(screen.getByRole("button", { name: "Wstaw do X" }));
    fireEvent.click(await screen.findByRole("button", { name: "Dopisz mimo to" }));
    await screen.findByText(/Wstawiono w pole posta/);
    expect(calls("insert_into_x")).toEqual([
      { text: "post", mode: "post", media: [] },
      { text: "post", mode: "append", media: [] },
    ]);
  });

  test("wątek wstawia się krok po kroku", async () => {
    await start();
    type("Pierwszy.\n---\nDrugi.");
    fireEvent.click(screen.getByRole("button", { name: "Wątek" }));
    fireEvent.click(screen.getByRole("button", { name: "Wstaw pierwszy (1 z 2)" }));
    fireEvent.click(await screen.findByRole("button", { name: "Wstaw następny (2 z 2)" }));
    await screen.findByText(/Cały wątek jest w X/);
    expect(calls("insert_into_x")).toEqual([
      { text: "Pierwszy. 1/2", mode: "post", media: [] },
      { text: "Drugi. 2/2", mode: "thread", media: [] },
    ]);
  });

  test("nieudane wstawienie nie oznacza posta jako wstawionego", async () => {
    answers.insert_into_x = () => "missing";
    await start();
    type("Pierwszy.\n---\nDrugi.");
    fireEvent.click(screen.getByRole("button", { name: "Wątek" }));
    fireEvent.click(screen.getByRole("button", { name: "Wstaw pierwszy (1 z 2)" }));
    await screen.findByText(/Nie widzę pola posta/);
    expect(screen.getByRole("button", { name: "Wstaw pierwszy (1 z 2)" })).toBeTruthy();
  });

  test("kopia automatyczna zapisuje się sama, ale nie z pustego programu", async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 26, 12) });
    try {
      render(<App />);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(calls("auto_backup")).toHaveLength(0);
      type("tekst");
      await vi.advanceTimersByTimeAsync(180_000);
      expect(calls("auto_backup")).toHaveLength(1);
      const { json, day } = calls("auto_backup")[0] as { json: string; day: string };
      expect(day).toMatch(/^\d{4}-\d\d-\d\d$/);
      expect(JSON.parse(json).current).toBe("tekst");
    } finally {
      vi.useRealTimers();
    }
  });

  test("po północy powstaje kopia na nowy dzień", async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 26, 23, 57) });
    try {
      render(<App />);
      type("tekst");
      await vi.advanceTimersByTimeAsync(240_000);
      expect(calls("auto_backup").map((c) => (c as { day: string }).day)).toEqual(["2026-12-26", "2026-12-27"]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("po uszkodzonym zapisie kopie automatyczne czekają na użytkownika", async () => {
    localStorage.setItem("pulpitx.drafts", "{zepsute");
    vi.useFakeTimers({ now: new Date(2026, 11, 26, 12) });
    try {
      render(<App />);
      type("tekst");
      await vi.advanceTimersByTimeAsync(120_000);
      expect(calls("auto_backup")).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Rozumiem" }));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(calls("auto_backup")).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test("błąd zasobnika wyłącza ustawienie i mówi dlaczego", async () => {
    answers.set_close_to_tray = ({ enabled }) => (enabled ? Promise.reject("Brak ikony.") : undefined);
    await start();
    const box = screen.getByLabelText(/działaj dalej w zasobniku/) as HTMLInputElement;
    fireEvent.click(box);
    await screen.findByText("Brak ikony.");
    expect(box.checked).toBe(false);
  });

  test("asystent AI jest domyślnie wyłączony i wysyła tekst dopiero po kliknięciu", async () => {
    answers.ai_run = () => "Krócej.";
    await start();
    type("Bardzo długi tekst.");
    expect(screen.queryByRole("button", { name: "Skróć" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Claude (własny klucz)" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Skróć" })).toHaveProperty("disabled", false));
    expect(calls("ai_run")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Skróć" }));
    fireEvent.click(await screen.findByRole("button", { name: "Użyj zamiast tekstu" }));
    expect(editor().value).toBe("Krócej.");
    expect(screen.getByRole("button", { name: /^Bardzo długi tekst/ })).toBeTruthy();
  });

  test("model Ollama z chmury nie jest wybierany sam i ma ostrzeżenie", async () => {
    answers.ai_ollama_models = () => ["gemma4:cloud", "gemma4:12b"];
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Ollama (lokalnie)" }));
    const select = (await screen.findByLabelText("Model")) as HTMLSelectElement;
    expect(select.value).toBe("gemma4:12b");
    expect(screen.queryByText(/działa w chmurze/)).toBeNull();
    fireEvent.change(select, { target: { value: "gemma4:cloud" } });
    expect(screen.getByText(/działa w chmurze/)).toBeTruthy();
  });

  const png = (name = "a.png", type = "image/png") => new File(["hej"], name, { type });
  const addFiles = (files: File[]) => fireEvent.change(screen.getByLabelText("Pliki grafik"), { target: { files } });

  test("grafika trafia do X razem z tekstem, także bez tekstu", async () => {
    await start();
    addFiles([png()]);
    await screen.findByAltText("Grafika 1");
    fireEvent.click(screen.getByRole("button", { name: "Wstaw do X" }));
    await screen.findByText(/Wstawiono w pole posta/);
    expect(calls("insert_into_x")).toEqual([{ text: "", mode: "post", media: [{ mime: "image/png", data: "aGVq" }] }]);
  });

  test("w wątku grafika idzie tylko z pierwszym postem", async () => {
    await start();
    addFiles([png()]);
    await screen.findByAltText("Grafika 1");
    type("Pierwszy.\n---\nDrugi.");
    fireEvent.click(screen.getByRole("button", { name: "Wątek" }));
    fireEvent.click(screen.getByRole("button", { name: "Wstaw pierwszy (1 z 2)" }));
    fireEvent.click(await screen.findByRole("button", { name: "Wstaw następny (2 z 2)" }));
    await screen.findByText(/Cały wątek jest w X/);
    expect(calls("insert_into_x").map((c) => (c as { media: unknown[] }).media.length)).toEqual([1, 0]);
  });

  test("szkic pamięta grafikę, a Wyczyść i Cofnij jej nie gubią", async () => {
    await start();
    type("post z obrazkiem");
    addFiles([png()]);
    await screen.findByAltText("Grafika 1");
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść" }));
    expect(screen.queryByAltText("Grafika 1")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    await screen.findByAltText("Grafika 1");
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść" }));
    fireEvent.click(screen.getByRole("button", { name: /^post z obrazkiem/ }));
    await screen.findByAltText("Grafika 1");
  });

  test("zły typ i piąta grafika są odrzucane z wyjaśnieniem", async () => {
    await start();
    addFiles([png("a.svg", "image/svg+xml")]);
    await screen.findByText(/JPG, PNG, WEBP i GIF/);
    addFiles([1, 2, 3, 4, 5].map((n) => png(`${n}.png`)));
    await screen.findByText(/najwyżej 4 grafiki/);
    expect(await screen.findAllByAltText(/^Grafika \d/)).toHaveLength(4);
  });

  test("grafiki nie udało się dodać: komunikat, nie sukces", async () => {
    answers.insert_into_x = () => "noimage";
    await start();
    type("tekst");
    addFiles([png()]);
    await screen.findByAltText("Grafika 1");
    fireEvent.click(screen.getByRole("button", { name: "Wstaw do X" }));
    await screen.findByText(/grafiki nie udało się dodać/);
  });
});
