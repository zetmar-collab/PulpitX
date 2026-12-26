import { useCallback, useEffect, useState } from "react";

/** Pilnuje, czy zapisy na dysk się udają. `failed` znika dopiero, gdy wszystko znów się zapisuje. */
export function useSaveGuard() {
  const [failing, setFailing] = useState<ReadonlySet<string>>(new Set());
  const report = useCallback((name: string, ok: boolean) => {
    setFailing((current) => {
      if (current.has(name) === !ok) return current;
      const next = new Set(current);
      if (ok) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);
  return { failed: failing.size > 0, report };
}

/** Zapisuje wartość przy każdej zmianie. `save` musi być stałą funkcją (z modułu storage). */
export function useSaved<T>(name: string, value: T, save: (value: T) => boolean, report: (name: string, ok: boolean) => void) {
  useEffect(() => {
    report(name, save(value));
  }, [name, value, save, report]);
}
