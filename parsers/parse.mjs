// Reference LLMRows parser (JavaScript, dependency-free).
//
//   import { parseRows, indexById, groupBy } from "./parse.mjs";
//   const records = parseRows(llmText);   // [{ type, fields }, ...]
//
// parseRows is defensive: unparseable lines (including a truncated final line)
// are skipped, so partial output still yields all the records that did parse.

/** Parse one line into { type, fields } or null if it is not a record. */
export function parseLine(line) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) return null; // blank or comment
  const m = trimmed.match(/^(\S+)\s*(.*)$/);
  if (!m) return null;
  const type = m[1];
  const fields = {};
  // key=value where value is either "quoted with spaces" or a bare token.
  const re = /([A-Za-z0-9_]+)=("([^"]*)"|(\S+))/g;
  let g;
  while ((g = re.exec(m[2]))) {
    fields[g[1]] = g[3] !== undefined ? g[3] : g[4];
  }
  // A record must have a type and at least one field (otherwise it is prose).
  return Object.keys(fields).length ? { type, fields } : { type, fields: {} };
}

/** Parse a full LLMRows document into a flat list of records. */
export function parseRows(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const rec = parseLine(line);
    if (rec) out.push(rec);
  }
  return out;
}

/** Index records that carry an `id` field: { id -> record }. */
export function indexById(records, idKey = "id") {
  const idx = new Map();
  for (const r of records) if (r.fields[idKey] != null) idx.set(r.fields[idKey], r);
  return idx;
}

/** Group records by type: { type -> record[] }. */
export function groupBy(records, key = "type") {
  const g = {};
  for (const r of records) (g[key === "type" ? r.type : r.fields[key]] ??= []).push(r);
  return g;
}

// --- demo ---------------------------------------------------------------
if (import.meta.url === `file://${process.argv[1]}`) {
  const sample = `person id=p1 name="Taro Yamada" role=engineer
company id=c1 name="Example Inc."
rel from=p1 type=works_at to=c1 confidence=0.98`;
  console.log(JSON.stringify(parseRows(sample), null, 2));
}
