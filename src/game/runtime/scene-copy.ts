import { WAR_CHAPTERS } from "./scene-entry";
import type { WorldId } from "./worlds";

const CHAPTER_LABELS: Partial<Record<WorldId, string>> = {
  missionary: "A FICTIONAL NEIGHBORHOOD CHALLENGE",
  hub: "",
  streets: "1 NEPHI 1–2 · ABOUT 600 BC",
  tree: "1 NEPHI 8 · LEHI’S VISION",
  "broken-bow": "1 NEPHI 16 · THE BROKEN BOW",
  bountiful: "1 NEPHI 17 · BUILDING THE SHIP",
  voyage: "1 NEPHI 18 · THE OCEAN VOYAGE",
  jacob: "JACOB 7 · FAITH IN CHRIST",
  ammon: "ALMA 17 · ABOUT 91 BC",
  waters: "MOSIAH 18 · ABOUT 147–145 BC",
  promised: "1 NEPHI 18 · 2 NEPHI 1–5",
  vineyard: "JACOB 5 · THE OLIVE VINEYARD",
  night: "1 NEPHI 4 · ABOUT 600 BC",
};

export function chapterLabel(id: WorldId): string {
  if (id === "missionary") return CHAPTER_LABELS.missionary!;
  return WAR_CHAPTERS[id] ?? CHAPTER_LABELS[id] ?? "1 NEPHI 3 · ABOUT 600 BC";
}
