import { useEffect, useState } from "react";
import { getImage } from "../images";

/** Adresy miniatur. Brak wpisu = jeszcze się wczytuje, null = pliku nie ma na tym komputerze. */
export function useImageUrls(ids: string[]): Record<string, string | null> {
  const [urls, setUrls] = useState<Record<string, string | null>>({});
  const key = ids.join(" ");
  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    void Promise.all(
      key.split(" ").filter(Boolean).map(async (id) => {
        const blob = await getImage(id).catch(() => undefined);
        if (!blob || !alive) return [id, null] as const;
        const url = URL.createObjectURL(blob);
        made.push(url);
        return [id, url] as const;
      }),
    ).then((entries) => {
      if (alive) setUrls(Object.fromEntries(entries));
      else made.forEach((url) => URL.revokeObjectURL(url));
    });
    return () => {
      alive = false;
      made.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [key]);
  return urls;
}
