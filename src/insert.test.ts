import { afterEach, beforeEach, expect, test, vi } from "vitest";
import source from "../src-tauri/src/insert.js?raw";

type Mode = "post" | "append" | "thread";
// Ten sam plik, który Rust wstrzykuje w stronę X.
const insert = (text: string, mode: Mode): string => (0, eval)(`${source.trimEnd()}(${JSON.stringify(text)}, "${mode}")`);
const status = () => (window as unknown as { __pulpitxInsert: string }).__pulpitxInsert;

const box = (n: number, text = "") => `<div data-testid="tweetTextarea_${n}" contenteditable="true">${text}</div>`;
const boxes = () => [...document.querySelectorAll('[contenteditable="true"]')].map((el) => el.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  // jsdom nie liczy układu strony i nie zna schowka, więc dostaje najprostsze zamienniki.
  Object.defineProperty(HTMLElement.prototype, "offsetParent", { configurable: true, get: () => document.body });
  vi.stubGlobal("DataTransfer", class { data = ""; files: File[] = []; items = { add: (f: File) => this.files.push(f) }; setData(_: string, v: string) { this.data = v; } });
  vi.stubGlobal("ClipboardEvent", class extends Event {
    clipboardData: { data: string };
    constructor(name: string, init: EventInit & { clipboardData: { data: string } }) {
      super(name, init);
      this.clipboardData = init.clipboardData;
    }
  });
  document.addEventListener("paste", onPaste);
});
afterEach(() => {
  document.removeEventListener("paste", onPaste);
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function onPaste(event: Event) {
  const { data } = (event as unknown as { clipboardData: { data: string } }).clipboardData;
  (event.target as HTMLElement).textContent += data;
  event.preventDefault();
}

test("puste pole dostaje tekst", () => {
  document.body.innerHTML = box(0);
  expect(insert('cudzysłów " i\nlinia', "post")).toBe("inserted");
  expect(boxes()).toEqual(['cudzysłów " i\nlinia']);
});

test("zajęte pole zostaje bez zmian, chyba że użytkownik chce dopisać", () => {
  document.body.innerHTML = box(0, "już coś jest");
  expect(insert("nowy", "post")).toBe("busy");
  expect(boxes()).toEqual(["już coś jest"]);
  expect(insert(" nowy", "append")).toBe("inserted");
  expect(boxes()).toEqual(["już coś jest nowy"]);
});

test("kolejny post wątku trafia do nowego pola", () => {
  document.body.innerHTML = `${box(0, "pierwszy")}<button data-testid="addButton"></button>`;
  document.querySelector("button")!.addEventListener("click", () => {
    setTimeout(() => document.body.insertAdjacentHTML("beforeend", box(1)), 250);
  });
  expect(insert("drugi", "thread")).toBe("opening");
  vi.advanceTimersByTime(500);
  expect(status()).toBe("inserted");
  expect(boxes()).toEqual(["pierwszy", "drugi"]);
});

test("wątek bez przycisku + nie skleja postów", () => {
  document.body.innerHTML = box(0, "pierwszy");
  expect(insert("drugi", "thread")).toBe("busy");
  expect(boxes()).toEqual(["pierwszy"]);
});

test("bez pola otwiera okno posta i czeka na nie", () => {
  document.body.innerHTML = '<button data-testid="SideNav_NewTweet_Button"></button>';
  document.querySelector("button")!.addEventListener("click", () => document.body.insertAdjacentHTML("beforeend", box(0)));
  expect(insert("tekst", "post")).toBe("opening");
  vi.advanceTimersByTime(200);
  expect(status()).toBe("inserted");
  expect(boxes()).toEqual(["tekst"]);
});

test("okno posta się nie pojawiło: missing, a nie sukces", () => {
  document.body.innerHTML = '<button data-testid="SideNav_NewTweet_Button"></button>';
  expect(insert("tekst", "post")).toBe("opening");
  vi.advanceTimersByTime(5000);
  expect(status()).toBe("missing");
});

test("strona bez pola i przycisku: missing albo loading", () => {
  expect(insert("tekst", "post")).toBe("missing");
  const spy = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  expect(insert("tekst", "post")).toBe("loading");
  spy.mockRestore();
});

test("grafika trafia do pola pliku przy polu posta", () => {
  document.body.innerHTML = `<div>${box(0)}<input type="file" data-testid="fileInput"></div>`;
  const input = document.querySelector("input")!;
  let got: File[] = [];
  Object.defineProperty(input, "files", { set: (v: File[]) => (got = v) });
  const changed = vi.fn();
  document.body.addEventListener("change", changed, { once: true });
  const page = window as unknown as { __pulpitxMedia?: unknown };
  page.__pulpitxMedia = [{ mime: "image/png", data: "aGVq" }];
  expect(insert("tekst", "post")).toBe("inserted");
  expect(got.map((f) => [f.name, f.type, f.size])).toEqual([["grafika-1.png", "image/png", 3]]);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(page.__pulpitxMedia).toBeUndefined();
});

test("bez pola pliku tekst zostaje, a status mówi o braku grafiki", () => {
  document.body.innerHTML = box(0);
  (window as unknown as { __pulpitxMedia?: unknown }).__pulpitxMedia = [{ mime: "image/png", data: "aGVq" }];
  expect(insert("tekst", "post")).toBe("noimage");
  expect(boxes()).toEqual(["tekst"]);
});
