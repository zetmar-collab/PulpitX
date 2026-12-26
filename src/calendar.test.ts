import { expect, test } from "vitest";
import { suggestTime, weekPlan, weekStart } from "./calendar";
import { displayUrl, previewSegments } from "./preview";

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime();

test("tydzień zaczyna się w poniedziałek, także w niedzielę i na przełomie roku", () => {
  expect(weekStart(at(2026, 12, 27, 23)).getTime()).toBe(at(2026, 12, 21));
  expect(weekStart(at(2026, 12, 21)).getTime()).toBe(at(2026, 12, 21));
  expect(weekStart(at(2026, 12, 30), 1).getTime()).toBe(at(2027, 1, 4));
});

test("posty trafiają do właściwych dni, także przy zmianie czasu", () => {
  const reminder = (id: string, time: number) => ({ id, at: time, text: id, done: false });
  // 29 marca 2026 doba w Polsce ma 23 godziny.
  const plan = weekPlan(
    [reminder("późno", at(2026, 3, 29, 23)), reminder("rano", at(2026, 3, 29, 8)), reminder("po", at(2026, 3, 30))],
    weekStart(at(2026, 3, 29)),
  );
  expect(plan).toHaveLength(7);
  expect(plan[6].items.map((r) => r.id)).toEqual(["rano", "późno"]);
});

test("proponowana godzina nie jest w przeszłości", () => {
  const now = at(2026, 12, 26, 15);
  expect(suggestTime(new Date(2026, 11, 28), now)).toBe(at(2026, 12, 28, 9));
  expect(suggestTime(new Date(2026, 11, 26), now)).toBe(at(2026, 12, 26, 16));
});

test("podgląd wyróżnia linki, konta i hashtagi, a tekst zostaje w całości", () => {
  const text = "👍 Hej @ala zobacz https://example.com/a #AI!";
  const segments = previewSegments(text);
  expect(segments.filter((s) => s.kind !== "plain").map((s) => s.text)).toEqual(["@ala", "example.com/a", "#AI"]);
  expect(segments.map((s) => s.text).join("")).toBe(text.replace("https://", ""));
});

test("długi link jest skracany", () => {
  expect(displayUrl("https://www.example.com/bardzo/dluga/sciezka/do/artykulu")).toBe("example.com/bardzo/dluga/sc…");
});
