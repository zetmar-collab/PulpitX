import { useRef } from "react";
import { IMAGE_TYPES, MAX_IMAGES } from "../images";

type Props = {
  ids: string[];
  urls: Record<string, string | null>;
  thread: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
};

export function ImageBar({ ids, urls, thread, onAdd, onRemove }: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="images">
      {ids.length > 0 && (
        <ul className="thumbs">
          {ids.map((id, i) => (
            <li key={id}>
              {urls[id] ? (
                <img src={urls[id]} alt={`Grafika ${i + 1}`} />
              ) : (
                <span className="quiet">{urls[id] === null ? "Brak pliku" : "…"}</span>
              )}
              <button type="button" aria-label={`Usuń grafikę ${i + 1}`} onClick={() => onRemove(id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="toolbar">
        <button type="button" className="ghost" disabled={ids.length >= MAX_IMAGES} onClick={() => input.current?.click()}>
          Dodaj grafikę
        </button>
        <small className="quiet">
          {ids.length > 0
            ? `${ids.length} z ${MAX_IMAGES}${thread ? " · trafi do pierwszego posta" : ""}`
            : "Możesz też wkleić ją do tekstu (Ctrl+V)."}
        </small>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={IMAGE_TYPES.join(",")}
        aria-label="Pliki grafik"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) onAdd(files);
        }}
      />
    </div>
  );
}
