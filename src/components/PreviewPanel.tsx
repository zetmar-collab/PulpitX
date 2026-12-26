import { useState } from "react";
import { previewSegments } from "../preview";

const FOLD = 280;

function Post({ text, position, images }: { text: string; position?: string; images: string[] }) {
  const [open, setOpen] = useState(false);
  const letters = [...text];
  const folded = !open && letters.length > FOLD;
  const shown = folded ? `${letters.slice(0, FOLD).join("").trimEnd()}…` : text;
  return (
    <li className="x-post">
      <div className="x-avatar" aria-hidden="true" />
      <div className="x-body">
        <p className="x-author">
          <strong>Ty</strong> <span>@twoje_konto · teraz{position ? ` · ${position}` : ""}</span>
        </p>
        <p className="x-text">
          {previewSegments(shown).map((segment, i) =>
            segment.kind === "plain" ? (
              segment.text
            ) : (
              <span key={i} className="x-link">
                {segment.text}
              </span>
            ),
          )}
        </p>
        {images.length > 0 && (
          <div className="x-media">
            {images.map((url) => (
              <img key={url} src={url} alt="" />
            ))}
          </div>
        )}
        {folded && (
          <button type="button" className="x-more" onClick={() => setOpen(true)}>
            Pokaż więcej
          </button>
        )}
      </div>
    </li>
  );
}

/** Przybliżony wygląd posta na X: łamanie linii, skrócone linki, wyróżnione konta i hashtagi. */
export function PreviewPanel({ posts, images }: { posts: string[]; images: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Podgląd posta</summary>
      {open && posts.length === 0 && <p className="quiet">Napisz tekst, a pokażę, jak mniej więcej wyglądałby na X.</p>}
      {open && posts.length > 0 && (
        <ol className="x-posts">
          {posts.map((post, i) => (
            <Post key={i} text={post} images={i === 0 ? images : []} position={posts.length > 1 ? `${i + 1} z ${posts.length}` : undefined} />
          ))}
        </ol>
      )}
    </details>
  );
}
