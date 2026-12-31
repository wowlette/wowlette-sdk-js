import { describe, expect, it } from "vitest";
import { canBecomePlain, countSegments, toPlainCharacters } from "../src/index.js";
import vectors from "./segments.json";

interface Vector { name: string; text: string; repeat?: number; suffix?: string; encoding: string; units: number; segments: number }

describe("countSegments", () => {
  for (const v of vectors as Vector[]) {
    it(v.name, () => {
      const text = v.text.repeat(v.repeat ?? 1) + (v.suffix ?? "");
      const info = countSegments(text);
      expect(info.encoding).toBe(v.encoding);
      expect(info.units).toBe(v.units);
      expect(info.segments).toBe(v.segments);
    });
  }

  it("flags messages over six parts", () => {
    expect(countSegments("a".repeat(153 * 6)).tooLong).toBe(false);
    expect(countSegments("a".repeat(153 * 6 + 1)).tooLong).toBe(true);
  });

  it("explains and fixes smart punctuation", () => {
    const info = countSegments("It’s “ready” – come in…");
    expect(info.encoding).toBe("UCS-2");
    expect(canBecomePlain(info)).toBe(true);
    expect(countSegments(toPlainCharacters("It’s “ready” – come in…")).encoding).toBe("GSM-7");
    expect(canBecomePlain(countSegments("Ready 🎉"))).toBe(false);
  });
});
