// docs/06: the two fonts were chosen because they have ₦ and every Yoruba
// letter. This reads each font file's character map and checks that every
// character we rely on is really there, so a font change can't drop them.
import { readFileSync } from 'node:fs';
import path from 'node:path';

const SAMPLE = '₦135,000 Ṣadé, Ọlá, Ẹ̀gbá ọ ẹ ṣ';
// Precomposed letters, plus the combining marks used to build the rest.
const COMBINING = [0x0300, 0x0301, 0x0323];

const FONT_FILES = [
  '@expo-google-fonts/anybody/600SemiBold/Anybody_600SemiBold.ttf',
  '@expo-google-fonts/reddit-sans/400Regular/RedditSans_400Regular.ttf',
  '@expo-google-fonts/reddit-sans/600SemiBold/RedditSans_600SemiBold.ttf',
  '@expo-google-fonts/reddit-sans/700Bold/RedditSans_700Bold.ttf',
];

function characterMap(file: string): Set<number> {
  const buf = readFileSync(path.join(__dirname, '../../node_modules', file));
  const tableCount = buf.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tableCount; i += 1) {
    const rec = 12 + i * 16;
    if (buf.toString('latin1', rec, rec + 4) === 'cmap') cmap = buf.readUInt32BE(rec + 8);
  }
  if (cmap < 0) throw new Error(`${file} has no character map`);

  const codes = new Set<number>();
  const subtables = buf.readUInt16BE(cmap + 2);
  for (let i = 0; i < subtables; i += 1) {
    const sub = cmap + buf.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = buf.readUInt16BE(sub);
    if (format === 4) {
      const segX2 = buf.readUInt16BE(sub + 6);
      const ends = sub + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const offsets = deltas + segX2;
      for (let s = 0; s < segX2; s += 2) {
        const end = buf.readUInt16BE(ends + s);
        const start = buf.readUInt16BE(starts + s);
        const delta = buf.readInt16BE(deltas + s);
        const rangeOffset = buf.readUInt16BE(offsets + s);
        for (let c = start; c <= end && c !== 0xffff; c += 1) {
          let glyph: number;
          if (rangeOffset === 0) glyph = (c + delta) & 0xffff;
          else {
            const at = offsets + s + rangeOffset + (c - start) * 2;
            glyph = buf.readUInt16BE(at);
            if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
          }
          if (glyph !== 0) codes.add(c);
        }
      }
    } else if (format === 12) {
      const groups = buf.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g += 1) {
        const at = sub + 16 + g * 12;
        const start = buf.readUInt32BE(at);
        const end = buf.readUInt32BE(at + 4);
        if (buf.readUInt32BE(at + 8) === 0 && start === end) continue;
        for (let c = start; c <= end; c += 1) codes.add(c);
      }
    }
  }
  return codes;
}

const needed = [
  ...new Set([...SAMPLE.normalize('NFC')].map((ch) => ch.codePointAt(0)!).filter((c) => c > 0x20)),
  ...COMBINING,
];

describe.each(FONT_FILES)('%s', (file) => {
  const map = characterMap(file);

  it('has ₦, every Yoruba letter we use, and the combining tone marks', () => {
    const missing = needed
      .filter((c) => !map.has(c))
      .map((c) => `U+${c.toString(16).toUpperCase()}`);
    expect(missing).toEqual([]);
  });

  it('is really read (sanity check on the reader)', () => {
    expect(map.has('A'.codePointAt(0)!)).toBe(true);
    expect(map.has(0x4e00)).toBe(false); // a CJK character these fonts don't have
  });
});
