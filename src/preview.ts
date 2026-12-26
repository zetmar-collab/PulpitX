import twitter from "twitter-text";

export type Segment = { text: string; kind: "plain" | "link" | "tag" };

const LINK_SHOWN = 27;

/** X pokazuje link bez protokołu i ucina długą ścieżkę. */
export function displayUrl(url: string): string {
  const bare = url.replace(/^https?:\/\/(www\.)?/i, "");
  return bare.length > LINK_SHOWN ? `${bare.slice(0, LINK_SHOWN)}…` : bare;
}

/** Dzieli tekst na zwykłe fragmenty, linki oraz @konta i #hashtagi. */
export function previewSegments(text: string): Segment[] {
  const marks = [
    ...twitter.extractUrlsWithIndices(text).map((e) => ({ at: e.indices, kind: "link" as const })),
    ...twitter.extractMentionsWithIndices(text).map((e) => ({ at: e.indices, kind: "tag" as const })),
    ...twitter.extractHashtagsWithIndices(text).map((e) => ({ at: e.indices, kind: "tag" as const })),
  ].sort((a, b) => a.at[0] - b.at[0]);
  const out: Segment[] = [];
  let done = 0;
  for (const { at, kind } of marks) {
    const [start, end] = at;
    if (start < done) continue;
    if (start > done) out.push({ text: text.slice(done, start), kind: "plain" });
    const raw = text.slice(start, end);
    out.push({ text: kind === "link" ? displayUrl(raw) : raw, kind });
    done = end;
  }
  if (done < text.length) out.push({ text: text.slice(done), kind: "plain" });
  return out;
}
