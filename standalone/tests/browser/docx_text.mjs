// Text of word/document.xml in a .docx given as a Buffer.
import zlib from "node:zlib";

export function docxText(z) {
  for (let at = z.readUInt32LE(z.length - 6); z.readUInt32LE(at) === 0x02014b50; ) {
    const n = z.readUInt16LE(at + 28);
    if (z.toString("utf8", at + 46, at + 46 + n) === "word/document.xml") {
      const head = z.readUInt32LE(at + 42);
      const from = head + 30 + z.readUInt16LE(head + 26) + z.readUInt16LE(head + 28);
      const data = z.subarray(from, from + z.readUInt32LE(at + 20));
      const xml = (z.readUInt16LE(at + 10) === 8 ? zlib.inflateRawSync(data) : data).toString("utf8");
      return xml.replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
    }
    at += 46 + n + z.readUInt16LE(at + 30) + z.readUInt16LE(at + 32);
  }
  throw new Error("word/document.xml not found");
}
