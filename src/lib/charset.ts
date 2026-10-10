/**
 * Feed and page bytes are not always UTF-8. Turkish sports sites often send
 * Windows-1254 while the phone's fetch decoder assumes UTF-8, which turns
 * ı, ş, ğ, ü, ö, and ç into U+FFFD. The XML encoding declaration is ignored
 * by that decoder, so it is read here.
 */

/** Windows-1254 code points for bytes 0x80–0xFF. Turkish letters match ISO-8859-9. */
const WIN1254 =
  '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021' +
  '\u02C6\u2030\u0160\u2039\u0152\u008D\u008E\u008F' +
  '\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014' +
  '\u02DC\u2122\u0161\u203A\u0153\u009D\u009E\u0178' +
  '\u00A0\u00A1\u00A2\u00A3\u00A4\u00A5\u00A6\u00A7' +
  '\u00A8\u00A9\u00AA\u00AB\u00AC\u00AD\u00AE\u00AF' +
  '\u00B0\u00B1\u00B2\u00B3\u00B4\u00B5\u00B6\u00B7' +
  '\u00B8\u00B9\u00BA\u00BB\u00BC\u00BD\u00BE\u00BF' +
  '\u00C0\u00C1\u00C2\u00C3\u00C4\u00C5\u00C6\u00C7' +
  '\u00C8\u00C9\u00CA\u00CB\u00CC\u00CD\u00CE\u00CF' +
  '\u011E\u00D1\u00D2\u00D3\u00D4\u00D5\u00D6\u00D7' +
  '\u00D8\u00D9\u00DA\u00DB\u00DC\u0130\u015E\u00DF' +
  '\u00E0\u00E1\u00E2\u00E3\u00E4\u00E5\u00E6\u00E7' +
  '\u00E8\u00E9\u00EA\u00EB\u00EC\u00ED\u00EE\u00EF' +
  '\u011F\u00F1\u00F2\u00F3\u00F4\u00F5\u00F6\u00F7' +
  '\u00F8\u00F9\u00FA\u00FB\u00FC\u0131\u015F\u00FF';

const TURKISH = /[çğıöşüÇĞİÖŞÜıİ]/g;

function decodeWindows1254(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chars = new Array<string>(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i] ?? 0;
    chars[i] = b < 0x80 ? String.fromCharCode(b) : WIN1254[b - 0x80] ?? '';
  }
  return chars.join('');
}

function declaredCharset(buf: ArrayBuffer, contentType: string | null): string | null {
  const fromHeader = /charset\s*=\s*["']?([^"';\s]+)/i.exec(contentType ?? '')?.[1];
  if (fromHeader) return fromHeader;
  const head = decodeWindows1254(buf.byteLength > 800 ? buf.slice(0, 800) : buf);
  return (
    /encoding\s*=\s*["']([^"']+)["']/i.exec(head)?.[1] ??
    /charset\s*=\s*["']?([^"';\s]+)/i.exec(head)?.[1] ??
    null
  );
}

function wantsTurkish8bit(charset: string | null): boolean {
  if (!charset) return false;
  return /1254|8859-9|iso-8859-9|latin-?5/i.test(charset);
}

/**
 * Text of an RSS, Atom, or HTML body.
 * Valid UTF-8 is kept. A Turkish 8-bit label, or a UTF-8 decode full of
 * replacement characters, is read as Windows-1254 instead.
 */
export function decodeDocument(buf: ArrayBuffer, contentType: string | null): string {
  const utf8 = new TextDecoder('utf-8').decode(buf);
  const replaced = utf8.split('\uFFFD').length - 1;
  const declared = declaredCharset(buf, contentType);
  if (replaced === 0 && !wantsTurkish8bit(declared)) return utf8;

  const turkish = decodeWindows1254(buf);
  if (replaced === 0) return utf8;
  const utf8Letters = utf8.match(TURKISH)?.length ?? 0;
  const turkishLetters = turkish.match(TURKISH)?.length ?? 0;
  return turkishLetters > utf8Letters ? turkish : utf8;
}
