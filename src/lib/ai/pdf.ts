import { inflateSync } from "node:zlib";
import { ParseSpeeds, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, type PDFObject } from "pdf-lib";

/** The page count of a PDF could not be established, so it must not be sent anywhere. */
export class PdfUnreadable extends Error {}

/** The most the PDF's own index (object and cross-reference streams) may unpack to. */
const MAX_INDEX_BYTES = 32 * 1024 * 1024;
const MAX_DEPTH = 64;
const name = (n: string) => PDFName.of(n);

/**
 * Compressed object streams are where newer PDFs keep their pages, and a
 * small file can unpack to gigabytes. Each one is unpacked here first with a
 * hard limit, before the parser (which has none) sees the file.
 */
function checkIndexSize(bytes: Buffer): void {
  let left = MAX_INDEX_BYTES;
  for (let at = bytes.indexOf("stream"); at >= 0; at = bytes.indexOf("stream", at + 6)) {
    if (bytes.toString("latin1", Math.max(0, at - 3), at) === "end") continue;
    // the dictionary in front of the data; names may be written with #xx escapes
    const window = bytes.toString("latin1", Math.max(0, at - 4096), at);
    const dict = window.slice(Math.max(0, window.lastIndexOf(" obj"))).replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    if (!/\/(ObjStm|XRef)\b/.test(dict) || !/\/Filter/.test(dict)) continue;
    // one plain Flate step is all any PDF writer uses for these
    if (!/\/Filter\s*(\/FlateDecode|\[\s*\/FlateDecode\s*\])/.test(dict)) throw new PdfUnreadable("unusual index compression");
    let start = at + 6;
    if (bytes[start] === 13) start++;
    if (bytes[start] === 10) start++;
    const end = bytes.indexOf("endstream", start);
    if (end < 0) throw new PdfUnreadable("index stream has no end");
    try { left -= inflateSync(bytes.subarray(start, end), { maxOutputLength: Math.max(1, left) }).length; }
    catch { throw new PdfUnreadable("index stream too large or damaged"); }
    if (left <= 0) throw new PdfUnreadable("index stream too large");
  }
}

/**
 * How many pages a PDF has, for the cost check before it is sent to the AI
 * (every page is billed). The file is parsed, compressed objects included,
 * and the answer is the highest of three counts that agree in an honest
 * file: the pages reached through the page tree, the total the tree states,
 * and the page objects the file holds. An encrypted or damaged file, or one
 * without pages, throws PdfUnreadable. Stops counting above `limit`.
 */
export async function pdfPages(bytes: Buffer, limit = 1000): Promise<number> {
  checkIndexSize(bytes);
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true, parseSpeed: ParseSpeeds.Fastest }); }
  catch { throw new PdfUnreadable("not readable, or protected with a password"); }

  let objects = 0;
  const isPage = (o: PDFObject | undefined) => o instanceof PDFDict && o.get(name("Type")) === name("Page");
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (isPage(o)) objects++;

  let reached = 0, stated = 0;
  const walk = (node: PDFObject | undefined, depth: number): void => {
    if (reached > limit) return;
    if (!(node instanceof PDFDict) || depth > MAX_DEPTH) throw new PdfUnreadable("damaged page tree");
    const kids = node.lookup(name("Kids"));
    if (kids === undefined) { reached++; return; }
    if (!(kids instanceof PDFArray)) throw new PdfUnreadable("damaged page tree");
    const count = node.lookup(name("Count"));
    if (count instanceof PDFNumber) stated = Math.max(stated, count.asNumber());
    for (let i = 0; i < kids.size() && reached <= limit; i++) walk(kids.lookup(i), depth + 1);
  };
  try { walk(doc.catalog.lookup(name("Pages")), 0); }
  catch (e) { throw e instanceof PdfUnreadable ? e : new PdfUnreadable("damaged page tree"); }
  const pages = Math.max(objects, reached, stated);
  if (!Number.isInteger(pages) || pages < 1) throw new PdfUnreadable("no pages");
  return pages;
}
