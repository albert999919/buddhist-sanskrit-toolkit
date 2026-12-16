// Text of word/document.xml in a .docx given as a Buffer, as a reader sees it: one line for each paragraph.
import assert from "node:assert";
import zlib from "node:zlib";

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (t) =>
  t.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (_m, hex, dec, name) => {
    if (name && !NAMED[name]) throw new Error("unknown entity " + name);
    return name ? NAMED[name] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec));
  });

export const xmlText = (xml) =>
  [...xml.matchAll(/<w:p[ >][^]*?<\/w:p>/g)].map(([p]) => [...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => unescapeXml(t[1])).join("") + "\n").join("");

// Entities are read once, and only w:t is text
assert.strictEqual(xmlText('<w:p><w:pPr/><w:r><w:t xml:space="preserve">&quot;a&quot; </w:t></w:r><w:r><w:instrText>X</w:instrText><w:t>&amp;lt;&#x115C3;</w:t></w:r></w:p><w:p/>'), '"a" &lt;\u{115C3}\n');

export function docxText(z) {
  for (let at = z.readUInt32LE(z.length - 6); z.readUInt32LE(at) === 0x02014b50; ) {
    const n = z.readUInt16LE(at + 28);
    if (z.toString("utf8", at + 46, at + 46 + n) === "word/document.xml") {
      const head = z.readUInt32LE(at + 42);
      const from = head + 30 + z.readUInt16LE(head + 26) + z.readUInt16LE(head + 28);
      const data = z.subarray(from, from + z.readUInt32LE(at + 20));
      const xml = (z.readUInt16LE(at + 10) === 8 ? zlib.inflateRawSync(data) : data).toString("utf8");
      return xmlText(xml);
    }
    at += 46 + n + z.readUInt16LE(at + 30) + z.readUInt16LE(at + 32);
  }
  throw new Error("word/document.xml not found");
}
