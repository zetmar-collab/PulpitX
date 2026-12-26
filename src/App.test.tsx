import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { findIssues } from "./spell/text";

const known = new Set(["i", "ab", "cd", "kot", "jest", "xx"]);
const fixes: Record<string, string[]> = { krakuf: ["Kraków"], warszafa: ["Warszawa"] };

vi.mock("./spell/client", () => ({
  warmSpellcheck: () => Promise.resolve(),
  checkSpelling: (text: string, _lang: string, personal: ReadonlySet<string>) =>
    Promise.resolve(
      findIssues(text, (w) => known.has(w.toLocaleLowerCase("pl")), (w) => fixes[w] ?? [], personal),
    ),
}));

vi.mock("./desktop", async (original) => ({
  ...(await original<typeof import("./desktop")>()),
  runningOnDesktop: () => false,
}));

const { default: App } = await import("./App");

function editor(): HTMLTextAreaElement {
  return screen.getByLabelText("Treść posta") as HTMLTextAreaElement;
}

function type(value: string) {
  fireEvent.change(editor(), { target: { value } });
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("App", () => {
  test("dwie podpowiedzi kliknięte po sobie trafiają we właściwe słowa", async () => {
    render(<App />);
    type("krakuf i warszafa");
    await screen.findByRole("button", { name: "Warszawa" });
    fireEvent.click(screen.getByRole("button", { name: "Kraków" }));
    fireEvent.click(screen.getByRole("button", { name: "Warszawa" }));
    expect(editor().value).toBe("Kraków i Warszawa");
  });

  test("podpowiedź nie psuje tekstu, który zmienił się od sprawdzenia", async () => {
    render(<App />);
    type("ab krakuf cd");
    await screen.findByRole("button", { name: "Kraków" });
    type("XX ab krakuf cd");
    fireEvent.click(screen.getByRole("button", { name: "Kraków" }));
    expect(editor().value).toBe("XX ab krakuf cd");
    expect(screen.getByText(/Tekst zmienił się od sprawdzenia/)).toBeTruthy();
  });

  test("zignorowane słowo nie wraca po edycji wcześniejszego tekstu", async () => {
    render(<App />);
    type("krakuf kot");
    await screen.findByRole("button", { name: "Kraków" });
    fireEvent.click(screen.getByRole("button", { name: "Ignoruj" }));
    type("jest krakuf kot");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByRole("button", { name: "Kraków" })).toBeNull();
  });

  test("Wyczyść zapisuje tekst w szkicach i pozwala cofnąć", async () => {
    render(<App />);
    type("ważny tekst");
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść" }));
    expect(editor().value).toBe("");
    expect(screen.getByText(/ważny tekst/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    expect(editor().value).toBe("ważny tekst");
  });

  test("wczytanie szkicu nie gubi bieżącego tekstu", async () => {
    render(<App />);
    type("pierwszy");
    fireEvent.click(screen.getByRole("button", { name: "Zachowaj szkic" }));
    type("drugi, niezapisany");
    fireEvent.click(screen.getByRole("button", { name: /^pierwszy/ }));
    expect(editor().value).toBe("pierwszy");
    expect(screen.getByRole("button", { name: /^drugi, niezapisany/ })).toBeTruthy();
  });

  test("tryb wątku dzieli długi tekst", async () => {
    render(<App />);
    type("Zdanie numer jeden jest tutaj. ".repeat(20));
    fireEvent.click(screen.getByRole("button", { name: "Wątek" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: /Wątek: 3 posty/ })).toBeTruthy());
    expect(screen.getAllByRole("button", { name: /^Kopiuj post \d$/ })).toHaveLength(3);
  });

  test("szablon wstawia się w miejscu kursora", async () => {
    render(<App />);
    type("Ala kota");
    fireEvent.click(screen.getByText(/Szablony i hashtagi/));
    fireEvent.change(screen.getByLabelText("Nowy szablon"), { target: { value: "ma" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Dodaj" }).at(-1)!);
    editor().setSelectionRange(3, 3);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "ma" }));
    });
    expect(editor().value).toBe("Ala ma kota");
  });

  test("licznik pokazuje długość jak na X", () => {
    render(<App />);
    type("👍 https://example.com");
    expect(screen.getByText("26 / 280")).toBeTruthy();
  });

  test("poprawka stylu wstawia przecinek", async () => {
    render(<App />);
    type("Myślę że kot");
    fireEvent.click(await screen.findByRole("button", { name: "Popraw" }));
    expect(editor().value).toBe("Myślę, że kot");
  });

  test("Cofnij po napisaniu nowego tekstu nie gubi nowego tekstu", () => {
    render(<App />);
    type("stary");
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść" }));
    type("nowy ważny");
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    expect(editor().value).toBe("stary");
    expect(screen.getByRole("button", { name: /^nowy ważny/ })).toBeTruthy();
  });

  test("ignorowane słowo zostaje do końca sesji, także po Wyczyść", async () => {
    render(<App />);
    type("krakuf");
    fireEvent.click(await screen.findByRole("button", { name: "Ignoruj" }));
    fireEvent.click(screen.getByRole("button", { name: "Wyczyść" }));
    type("krakuf kot warszafa");
    await screen.findByRole("button", { name: "Warszawa" });
    expect(screen.queryByRole("button", { name: "Kraków" })).toBeNull();
  });

  test("wczytany szkic zapisuje się w miejscu, a zapis można cofnąć", () => {
    render(<App />);
    type("wersja 1");
    fireEvent.click(screen.getByRole("button", { name: "Zachowaj szkic" }));
    type("wersja 2");
    fireEvent.click(screen.getByRole("button", { name: "Zapisz zmiany w szkicu" }));
    expect(screen.getByText("Szkice (1)")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^wersja 2/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    expect(screen.getByRole("button", { name: /^wersja 1/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zapisz jako nowy" }));
    expect(screen.getByText("Szkice (2)")).toBeTruthy();
  });

  test("po ręcznym wyczyszczeniu edytora nowy post nie nadpisuje szkicu", () => {
    render(<App />);
    type("pierwszy post");
    fireEvent.click(screen.getByRole("button", { name: "Zachowaj szkic" }));
    type("");
    type("drugi post");
    fireEvent.click(screen.getByRole("button", { name: "Zachowaj szkic" }));
    expect(screen.getByText("Szkice (2)")).toBeTruthy();
  });

  test("usunięty szkic można przywrócić", () => {
    render(<App />);
    type("do kosza");
    fireEvent.click(screen.getByRole("button", { name: "Zachowaj szkic" }));
    fireEvent.click(screen.getByRole("button", { name: /^Usuń szkic/ }));
    expect(screen.queryByText("Szkice (1)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cofnij" }));
    expect(screen.getByText("Szkice (1)")).toBeTruthy();
  });

  test("nieudany zapis nie udaje sukcesu", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("brak miejsca");
    });
    render(<App />);
    type("tekst");
    fireEvent.click(screen.getByRole("button", { name: "Zachowaj szkic" }));
    expect(screen.queryByText("Szkic zapisany na tym komputerze.")).toBeNull();
    expect(screen.getByText(/Nie udało się zapisać szkicu/)).toBeTruthy();
    expect(screen.getByText(/zmiany znikną po zamknięciu/)).toBeTruthy();
    spy.mockRestore();
  });

  test("uszkodzony zapis: ostrzeżenie i odłożony oryginał", () => {
    localStorage.setItem("pulpitx.drafts", "{uszkodzony");
    render(<App />);
    expect(localStorage.getItem("pulpitx.drafts.uszkodzone")).toBe("{uszkodzony");
    fireEvent.click(screen.getByRole("button", { name: "Rozumiem" }));
    cleanup();
    render(<App />);
    expect(screen.queryByRole("button", { name: "Rozumiem" })).toBeNull();
  });

  test("minione przypomnienie czeka w oknie, aż użytkownik je zamknie", () => {
    localStorage.setItem("pulpitx.reminders", JSON.stringify([{ id: "1", at: 1000, text: "zaległy post", done: false }]));
    render(<App />);
    type("cokolwiek");
    expect(screen.getByText(/Pora na post/)).toBeTruthy();
    cleanup();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Zamknij" }));
    expect(screen.queryByText(/Pora na post/)).toBeNull();
    expect(JSON.parse(localStorage.getItem("pulpitx.reminders")!)[0].done).toBe(true);
  });

  test("przypomnienie odzywa się o czasie", () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem("pulpitx.reminders", JSON.stringify([{ id: "1", at: Date.now() + 60_000, text: "za minutę", done: false }]));
      render(<App />);
      expect(screen.queryByText(/Pora na post/)).toBeNull();
      act(() => void vi.advanceTimersByTime(76_000));
      expect(screen.getByText(/Pora na post/)).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  test("limit Premium zmienia licznik i jest zapamiętany", () => {
    render(<App />);
    fireEvent.click(screen.getByLabelText(/konto Premium/));
    type("a".repeat(300));
    expect(screen.getByText("300 / 25000")).toBeTruthy();
    cleanup();
    render(<App />);
    expect(screen.getByText("300 / 25000")).toBeTruthy();
  });
});
