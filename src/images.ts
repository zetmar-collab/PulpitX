/**
 * Grafiki do postów. Pliki leżą w IndexedDB na tym komputerze (localStorage ma za mało miejsca),
 * a edytor, szkice i przypomnienia trzymają tylko ich identyfikatory.
 */
import { newId } from "./storage";

export const MAX_IMAGES = 4;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const MB = 1024 * 1024;

/** Limity X: 5 MB na zdjęcie, 15 MB na GIF. Zwraca powód odmowy albo null. */
export function imageProblem(file: Blob): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "X przyjmuje grafiki JPG, PNG, WEBP i GIF.";
  const max = file.type === "image/gif" ? 15 : 5;
  if (file.size > max * MB) return `Plik jest za duży. X przyjmuje do ${max} MB.`;
  if (file.size === 0) return "Plik jest pusty.";
  return null;
}

// Bez IndexedDB (testy, zablokowana pamięć) grafiki żyją do zamknięcia programu.
const memory = new Map<string, Blob>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("pulpitx-images", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("images");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("images", mode);
      const request = work(tx.objectStore("images"));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const hasDb = () => typeof indexedDB !== "undefined";

export async function putImage(blob: Blob): Promise<string> {
  const id = newId();
  if (hasDb()) await run("readwrite", (store) => store.put(blob, id));
  else memory.set(id, blob);
  return id;
}

export async function getImage(id: string): Promise<Blob | undefined> {
  return hasDb() ? run<Blob | undefined>("readonly", (store) => store.get(id)) : memory.get(id);
}

/** Usuwa pliki, do których nic się już nie odwołuje. */
export async function pruneImages(used: ReadonlySet<string>): Promise<void> {
  if (!hasDb()) return;
  const keys = await run("readonly", (store) => store.getAllKeys());
  for (const key of keys) if (!used.has(String(key))) await run("readwrite", (store) => store.delete(key));
}

export type Media = { mime: string; data: string };

/** Treść pliku w base64, do przekazania stronie X. */
export function toMedia(blob: Blob): Promise<Media> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ mime: blob.type, data: String(reader.result).replace(/^[^,]*,/, "") });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
