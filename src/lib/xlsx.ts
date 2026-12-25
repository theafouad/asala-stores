/** قراءة وكتابة ملفات .xlsx من غير مكتبة Excel كبيرة: الملف عبارة عن zip جواه XML */
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { SaxesParser } from "saxes";

export type Cell = string | number | boolean | Date | null;
export type SheetData = { name: string; rows: Map<number, Cell[]> };
export class XlsxError extends Error {}

/* ---------- القراءة ---------- */
type Handler = { open?(name: string, attrs: Record<string, string>): void; close?(name: string): void; text?(t: string): void };
function parseXml(xml: string, h: Handler) {
  const p = new SaxesParser({ position: false });
  const local = (n: string) => n.slice(n.indexOf(":") + 1);
  p.on("error", (e) => { throw e; });
  p.on("opentag", (t) => h.open?.(local(t.name), Object.fromEntries(Object.entries(t.attributes as Record<string, string>).map(([k, v]) => [local(k), v]))));
  p.on("closetag", (t) => h.close?.(local(t.name)));
  p.on("text", (t) => h.text?.(t));
  p.on("cdata", (t) => h.text?.(t));
  p.write(xml).close();
}
const colIndex = (ref: string) => [...ref.replace(/\d+$/, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

export function readXlsx(bytes: Uint8Array, limits = { unpacked: 60_000_000, rows: 60_000, cols: 60 }): SheetData[] {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new XlsxError("الملف بصيغة Excel قديمة (‎.xls) أو عليه كلمة سر. احفظه من Excel باسم ‎.xlsx من غير كلمة سر");
  let size = 0, files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!/\.(xml|rels)$/i.test(f.name)) return false;
        size += f.originalSize;
        if (size > limits.unpacked) throw new XlsxError("الملف كبير زيادة. قسّمه على أكتر من ملف");
        return true;
      },
    });
  } catch (e) {
    throw e instanceof XlsxError ? e : new XlsxError("ده مش ملف Excel سليم. ارفع ملف ‎.xlsx");
  }
  const byName = new Map(Object.keys(files).map((k) => [k.replace(/^\//, "").toLowerCase(), k]));
  const get = (path: string) => { const k = byName.get(path.replace(/^\//, "").toLowerCase()); return k ? strFromU8(files[k]) : null; };
  try {
    const wb = get("xl/workbook.xml"), rels = get("xl/_rels/workbook.xml.rels");
    if (!wb || !rels) throw new XlsxError("ده مش ملف Excel سليم. ارفع ملف ‎.xlsx");
    const target = new Map<string, string>(), sheets: { name: string; path: string }[] = [];
    let date1904 = false;
    parseXml(rels, { open: (n, a) => { if (n === "Relationship") target.set(a.Id, a.Target.startsWith("/") ? a.Target.slice(1) : `xl/${a.Target}`); } });
    parseXml(wb, { open: (n, a) => {
      if (n === "workbookPr") date1904 = a.date1904 === "1" || a.date1904 === "true";
      if (n === "sheet") sheets.push({ name: a.name, path: target.get(a.id) ?? "" });
    } });

    const strings: string[] = [], ss = get("xl/sharedStrings.xml");
    if (ss) {
      let cur = "", inT = false, phonetic = false;
      parseXml(ss, {
        open: (n) => { if (n === "si") cur = ""; else if (n === "rPh") phonetic = true; else if (n === "t") inT = !phonetic; },
        close: (n) => { if (n === "si") strings.push(cur); else if (n === "rPh") phonetic = false; else if (n === "t") inT = false; },
        text: (t) => { if (inT) cur += t; },
      });
    }
    const isDate: boolean[] = [], st = get("xl/styles.xml");
    if (st) {
      const custom = new Map<number, boolean>();
      let xfs = false;
      parseXml(st, {
        open: (n, a) => {
          if (n === "numFmt") custom.set(Number(a.numFmtId), /[ymdhs]/i.test(a.formatCode.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")));
          if (n === "cellXfs") xfs = true;
          if (n === "xf" && xfs) { const id = Number(a.numFmtId ?? 0); isDate.push(custom.get(id) ?? DATE_IDS.has(id)); }
        },
        close: (n) => { if (n === "cellXfs") xfs = false; },
      });
    }
    return sheets.flatMap(({ name, path }) => {
      const xml = get(path);
      if (!xml) return [];
      const rows = new Map<number, Cell[]>();
      let r = 0, c = -1, type = "", style = 0, val = "", inV = false, phonetic = false;
      parseXml(xml, {
        open: (n, a) => {
          if (n === "row") { r = a.r ? Number(a.r) : r + 1; c = -1; }
          else if (n === "c") { c = a.r ? colIndex(a.r) : c + 1; type = a.t ?? "n"; style = Number(a.s ?? 0); val = ""; }
          else if (n === "rPh") phonetic = true;
          else if (n === "v" || n === "t") inV = !phonetic;
        },
        text: (t) => { if (inV) val += t; },
        close: (n) => {
          if (n === "v" || n === "t") inV = false;
          else if (n === "rPh") phonetic = false;
          else if (n === "c" && val !== "" && c >= 0 && c < limits.cols) {
            let v: Cell;
            if (type === "s") v = strings[Number(val)] ?? "";
            else if (type === "b") v = val === "1";
            else if (type === "d") v = new Date(val);
            else if (type === "n") { const x = Number(val); v = isDate[style] ? new Date(Math.round((x + (date1904 ? 1462 : 0) - 25569) * 86400) * 1000) : x; }
            else v = val; // str, inlineStr, e
            if (typeof v === "string" && !v.trim()) return;
            let row = rows.get(r);
            if (!row) {
              if (rows.size >= limits.rows) throw new XlsxError(`شيت «${name}» فيه أكتر من ${limits.rows} صف. قسّمه على أكتر من ملف`);
              rows.set(r, (row = []));
            }
            row[c] = v;
          }
        },
      });
      return [{ name, rows }];
    });
  } catch (e) {
    throw e instanceof XlsxError ? e : new XlsxError("مش عارفين نقرا الملف. افتحه في Excel واحفظه تاني باسم ‎.xlsx");
  }
}

/* ---------- الكتابة ---------- */
export type Column = { title: string; width: number; required?: boolean; format?: "text" | "money" | "int" | "date"; list?: string; strict?: boolean; help?: string };
export type OutSheet = { name: string; columns: Column[]; rows: (string | number | null | undefined)[][]; hidden?: boolean; plain?: boolean };

// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const serial = (d: string) => Date.parse(d + "T00:00:00Z") / 864e5 + 25569;
const STYLE = { text: 1, money: 2, int: 3, date: 4 } as const, REQUIRED = 5, OPTIONAL = 6, TITLE = 7, WRAP = 8;

/** lists: اسم القائمة ← القيم. بتتكتب في شيت مخفي وتتربط بالأعمدة كقوائم اختيار. */
export function writeXlsx(sheets: OutSheet[], lists: Record<string, string[]> = {}): Uint8Array {
  const names = Object.keys(lists).filter((k) => lists[k].length);
  const all: OutSheet[] = names.length ? [...sheets, { name: "قوائم", hidden: true, plain: true, columns: names.map((n) => ({ title: n, width: 20 })), rows: Array.from({ length: Math.max(...names.map((n) => lists[n].length)) }, (_, i) => names.map((n) => lists[n][i])) }] : sheets;
  const files: Record<string, Uint8Array> = {}, put = (p: string, x: string) => { files[p] = strToU8(HEAD + x); };
  const text = (ref: string, s: number, v: string) => `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;

  all.forEach((sh, k) => {
    const n = k + 1, last = colName(sh.columns.length - 1);
    const head = sh.plain ? "" : `<row r="1" ht="30" customHeight="1">${sh.columns.map((c, i) => text(`${colName(i)}1`, c.required ? REQUIRED : OPTIONAL, c.title + (c.required ? " *" : ""))).join("")}</row>`;
    const body = sh.rows.map((r, i) => {
      const y = i + (sh.plain ? 1 : 2);
      return `<row r="${y}">${sh.columns.map((c, j) => {
        const v = r[j], ref = `${colName(j)}${y}`, s = sh.plain ? (!sh.hidden && j === 0 && r.length === 1 ? TITLE : WRAP) : STYLE[c.format ?? "text"];
        if (v === null || v === undefined || v === "") return "";
        if (c.format === "date") return `<c r="${ref}" s="${s}"><v>${serial(String(v))}</v></c>`;
        return typeof v === "number" ? `<c r="${ref}" s="${s}"><v>${v}</v></c>` : text(ref, s, v);
      }).join("")}</row>`;
    }).join("");
    const rules = sh.plain ? [] : sh.columns.flatMap((c, i) => {
      if (!c.list || !names.includes(c.list)) return [];
      const L = colName(names.indexOf(c.list));
      return `<dataValidation type="list" allowBlank="1" showErrorMessage="${c.strict ? 1 : 0}" errorTitle="قيمة مش من القائمة" error="اختار من القائمة" sqref="${colName(i)}2:${colName(i)}5001"><formula1>'قوائم'!$${L}$1:$${L}$${lists[c.list].length}</formula1></dataValidation>`;
    });
    const notes = sh.plain ? [] : sh.columns.flatMap((c, i) => (c.help ? [{ ref: `${colName(i)}1`, col: i, help: c.help }] : []));
    put(`xl/worksheets/sheet${n}.xml`, `<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"${k ? "" : ' tabSelected="1"'}${sh.plain ? ' showGridLines="0"' : ""}>${sh.plain ? "" : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'}</sheetView></sheetViews><cols>${sh.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" style="${sh.plain ? 0 : STYLE[c.format ?? "text"]}" customWidth="1"/>`).join("")}</cols><sheetData>${head}${body}</sheetData>${sh.plain ? "" : `<autoFilter ref="A1:${last}${Math.max(2, sh.rows.length + 1)}"/>`}${rules.length ? `<dataValidations count="${rules.length}">${rules.join("")}</dataValidations>` : ""}${notes.length ? '<legacyDrawing r:id="rId1"/>' : ""}</worksheet>`);
    if (notes.length) {
      put(`xl/comments${n}.xml`, `<comments xmlns="${NS}"><authors><author>أصالة</author></authors><commentList>${notes.map((x) => `<comment ref="${x.ref}" authorId="0"><text><r><t xml:space="preserve">${esc(x.help)}</t></r></text></comment>`).join("")}</commentList></comments>`);
      files[`xl/drawings/vmlDrawing${n}.vml`] = strToU8(`<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"/>${notes.map((x, i) => `<v:shape id="_x0000_s${n * 1024 + i + 1}" type="#_x0000_t202" style="position:absolute;width:200pt;height:70pt;visibility:hidden" fillcolor="#fffbe6"><x:ClientData ObjectType="Note"><x:Anchor>${x.col}, 10, 1, 5, ${x.col + 3}, 10, 5, 5</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>0</x:Row><x:Column>${x.col}</x:Column></x:ClientData></v:shape>`).join("")}</xml>`);
      put(`xl/worksheets/_rels/sheet${n}.xml.rels`, `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/vmlDrawing" Target="../drawings/vmlDrawing${n}.vml"/><Relationship Id="rId2" Type="${REL}/comments" Target="../comments${n}.xml"/></Relationships>`);
    }
  });
  const withNotes = all.flatMap((s, i) => (!s.plain && s.columns.some((c) => c.help) ? [i + 1] : []));
  const font = (x = "", color = "FF2A1A24", sz = 11) => `<font>${x}<sz val="${sz}"/><color rgb="${color}"/><name val="Arial"/></font>`;
  const fill = (c: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${c}"/></patternFill></fill>`;
  const xf = (o: { num?: number; font?: number; fill?: number; align?: string }) => `<xf numFmtId="${o.num ?? 0}" fontId="${o.font ?? 0}" fillId="${o.fill ?? 0}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1">${o.align ?? '<alignment horizontal="right" readingOrder="2"/>'}</xf>`;
  const center = '<alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/>', wrap = '<alignment horizontal="right" vertical="top" wrapText="1" readingOrder="2"/>';
  put("xl/styles.xml", `<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><fonts count="4">${font()}${font("<b/>", "FFFFFFFF")}${font("<b/>", "FF430F28")}${font("<b/>", "FF8C1D4B", 14)}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("FF8C1D4B")}${fill("FFF3DDE7")}</fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9">${xf({})}${xf({ num: 49 })}${xf({ num: 2 })}${xf({ num: 1 })}${xf({ num: 164 })}${xf({ num: 49, font: 1, fill: 2, align: center })}${xf({ num: 49, font: 2, fill: 3, align: center })}${xf({ font: 3, align: wrap })}${xf({ align: wrap })}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`);
  put("xl/workbook.xml", `<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${all.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ""} r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  put("xl/_rels/workbook.xml.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${all.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`);
  put("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  const CT = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  put("[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>${all.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join("")}${withNotes.map((n) => `<Override PartName="/xl/comments${n}.xml" ContentType="${CT}.comments+xml"/>`).join("")}</Types>`);
  return zipSync(files, { level: 6 });
}
