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

// Nowy układ X (grudzień 2026): <textarea> bez data-testid.
const PLUS = '<button aria-label="Dodaj kolejny wpis"><svg><path d="M13 4v7h7v2h-7v7h-2v-7H4v-2h7V4z"/></svg></button>';
const area = (extra = "") => `<div class="c"><textarea></textarea>${extra}<input type="file" accept="image/png">${PLUS}<button class="send">Wpis</button></div>`;
const values = () => [...document.querySelectorAll("textarea")].map((el) => el.value);
const onHome = (path = "/home") => window.history.replaceState(null, "", path);

test("nowy układ: tekst trafia do pola na stronie głównej, a zajęte pole jest chronione", () => {
  onHome();
  document.body.innerHTML = area();
  const changed = vi.fn();
  document.querySelector("textarea")!.addEventListener("input", changed);
  expect(insert("linia 1\nlinia 2", "post")).toBe("inserted");
  expect(values()).toEqual(["linia 1\nlinia 2"]);
  expect(changed).toHaveBeenCalled();
  expect(insert("inny", "post")).toBe("busy");
  expect(insert(" i dalej", "append")).toBe("inserted");
  expect(values()).toEqual(["linia 1\nlinia 2 i dalej"]);
});

test("nowy układ: + przenosi wątek do okna i nic nie jest publikowane", () => {
  onHome();
  document.body.innerHTML = area();
  const send = vi.fn();
  document.querySelector(".send")!.addEventListener("click", send);
  insert("pierwszy", "post");
  document.querySelector("[aria-label]")!.addEventListener("click", () => {
    document.querySelector("textarea")!.value = "";
    setTimeout(() => {
      document.body.insertAdjacentHTML("beforeend", `<div role="dialog">${area("<textarea></textarea>")}</div>`);
      document.querySelectorAll("textarea")[1].value = "pierwszy";
    }, 300);
  });
  expect(insert("drugi", "thread")).toBe("opening");
  vi.advanceTimersByTime(1000);
  expect(status()).toBe("inserted");
  expect(values()).toEqual(["", "pierwszy", "drugi"]);
  expect(send).not.toHaveBeenCalled();
});

test("nowy układ: pole odpowiedzi pod cudzym postem nie jest używane", () => {
  onHome("/ktos/status/1");
  document.body.innerHTML = `${area()}<a href="/compose/post">Wpis</a>`;
  document.querySelector("a")!.addEventListener("click", (event) => {
    event.preventDefault();
    document.body.insertAdjacentHTML("beforeend", `<div role="dialog">${area()}</div>`);
  });
  expect(insert("mój post", "post")).toBe("opening");
  vi.advanceTimersByTime(300);
  expect(status()).toBe("inserted");
  expect(values()).toEqual(["", "mój post"]);
});
