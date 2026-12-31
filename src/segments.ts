// SMS segment counter: the same rules the Wowlette SMS API bills with, so you
// can show the cost before sending.
//
//   GSM-7 : 160 characters in one SMS, 153 per part when longer; ^ { } \ [ ] ~ | €
//           and form feed cost 2.
//   UCS-2 : the whole message, as soon as ANY character is outside GSM-7 (emoji,
//           non-Latin scripts, smart quotes…). 70 in one SMS, 67 per part; emoji
//           and other astral characters cost 2.
//   A character is never split across parts. Maximum 6 parts.

export type Encoding = "GSM-7" | "UCS-2";

export const GSM7_SINGLE = 160;
export const GSM7_PART = 153;
export const UCS2_SINGLE = 70;
export const UCS2_PART = 67;
export const MAX_SEGMENTS = 6;

const GSM7_BASIC = new Set(
  Array.from(
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?" +
      "¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
  ),
);
const GSM7_EXTENDED = new Set(Array.from("^{}\\[~]|€\f"));

export interface SegmentInfo {
  encoding: Encoding;
  /** Characters, counted by code point (an emoji is one). */
  characters: number;
  /** GSM-7 septets or UCS-2 16-bit units: what the limit is measured in. */
  units: number;
  /** Billable SMS parts (0 for an empty message). */
  segments: number;
  /** The size of each part at this length: 160, 153, 70 or 67. */
  perSegment: number;
  /** Units left in the last part before another is needed. */
  remaining: number;
  /** Distinct characters that forced UCS-2 (up to 10). */
  nonGsmChars: string[];
  /** More than MAX_SEGMENTS parts: the API rejects it. */
  tooLong: boolean;
}

/** Counts the SMS parts a message will be billed as. */
export function countSegments(text: string): SegmentInfo {
  const chars = Array.from(text);
  let encoding: Encoding = "GSM-7";
  const nonGsmChars: string[] = [];

  for (const c of chars) {
    if (GSM7_BASIC.has(c) || GSM7_EXTENDED.has(c)) continue;
    encoding = "UCS-2";
    if (nonGsmChars.length < 10 && !nonGsmChars.includes(c)) nonGsmChars.push(c);
  }

  const costs = chars.map((c) => {
    if (encoding === "GSM-7") return GSM7_EXTENDED.has(c) ? 2 : 1;
    return (c.codePointAt(0) ?? 0) > 0xffff ? 2 : 1;
  });
  const units = costs.reduce((a, b) => a + b, 0);

  const [single, part] = encoding === "GSM-7" ? [GSM7_SINGLE, GSM7_PART] : [UCS2_SINGLE, UCS2_PART];

  let segments = 0;
  let perSegment = single;
  let remaining = single;
  if (units > 0 && units <= single) {
    segments = 1;
    remaining = single - units;
  } else if (units > single) {
    segments = 1;
    let used = 0;
    for (const c of costs) {
      if (used + c > part) {
        segments++;
        used = 0;
      }
      used += c;
    }
    perSegment = part;
    remaining = part - used;
  }

  return { encoding, characters: chars.length, units, segments, perSegment, remaining, nonGsmChars, tooLong: segments > MAX_SEGMENTS };
}

// Characters often pasted from Word or WhatsApp that silently switch a message
// to Unicode, with their plain GSM-7 equivalents.
const PLAIN_REPLACEMENTS: Record<string, string> = {
  "“": '"', "”": '"', "„": '"', "‘": "'", "’": "'", "‚": "'",
  "–": "-", "—": "-", "…": "...", " ": " ", "•": "-", "´": "'", "ʼ": "'",
};

/** Replaces smart quotes, dashes, the ellipsis and similar look-alikes with plain characters, so the message stays GSM-7. */
export function toPlainCharacters(text: string): string {
  return Array.from(text, (c) => PLAIN_REPLACEMENTS[c] ?? c).join("");
}

/** True when every character forcing UCS-2 has a plain replacement, so toPlainCharacters() would make the message GSM-7. */
export function canBecomePlain(info: SegmentInfo): boolean {
  return info.nonGsmChars.length > 0 && info.nonGsmChars.every((c) => c in PLAIN_REPLACEMENTS);
}
