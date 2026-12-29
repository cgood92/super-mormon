import assert from "node:assert/strict";
import test from "node:test";
import { chapterLabel } from "./scene-copy";
import { WAR_CHAPTERS } from "./scene-entry";
import type { WorldId } from "./worlds";

test("chapter labels preserve gallery, scripture and fictional scene distinctions", () => {
  assert.equal(chapterLabel("hub"), "");
  assert.equal(
    chapterLabel("missionary"),
    "A FICTIONAL NEIGHBORHOOD CHALLENGE",
  );
  assert.equal(chapterLabel("streets"), "1 NEPHI 1–2 · ABOUT 600 BC");
  assert.equal(chapterLabel("house"), "1 NEPHI 3 · ABOUT 600 BC");
  assert.equal(chapterLabel("night"), "1 NEPHI 4 · ABOUT 600 BC");
  assert.equal(chapterLabel("voyage"), "1 NEPHI 18 · THE OCEAN VOYAGE");
});

test("later chapter copy uses scripture labels", () => {
  for (const [id, chapter] of Object.entries(WAR_CHAPTERS)) {
    assert.equal(chapterLabel(id as WorldId), chapter);
  }
});
