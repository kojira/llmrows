// Reproducible benchmark: direct JSON vs LLMRows on a moderately nested task.
//
//   LLM_BASE=http://host:port/v1 MODEL=your-model K=8 node benchmark/bench.mjs
//
// Talks to any OpenAI-compatible /chat/completions endpoint. Prints per-run
// lines and a final JSON summary. See BENCHMARK.md for an example result.
import { parseRows } from "../parsers/parse.mjs";

const BASE = process.env.LLM_BASE || "http://localhost:8000/v1";
const MODEL = process.env.MODEL || "local-model";
const API_KEY = process.env.API_KEY || "sk-local";
const K = Number(process.env.K) || 8;
const TARGET = { departments: 6, employees: 24, skills: 72 };

const TASK = `Invent a fictional company org chart. Requirements:
- Exactly 6 departments (e.g. Engineering, Sales, Marketing, Finance, HR, Support).
- Each department has exactly 4 employees (24 employees total).
- Each employee has: a unique id, a name, a job title, exactly 3 skills, and reports_to (the id of their manager, or none for a department head).
- Exactly one department head per department (reports_to=none); the other 3 report to the head.`;

const JSON_PROMPT = `${TASK}

Output ONLY a JSON object with this shape (no prose, no code fence):
{"company":"<name>","departments":[{"name":"<dept>","employees":[{"id":"<id>","name":"<name>","title":"<title>","skills":["<s1>","<s2>","<s3>"],"reports_to":"<manager id or none>"}]}]}`;

const ROWS_PROMPT = `${TASK}

Output ONLY LLMRows (no prose, no code fence). Use exactly these records in key=value form:
company name="<name>"
department id=d1 name="Engineering"
employee id=e1 dept=d1 name="<name>" title="<title>" reports_to=none
skill employee=e1 value="<skill>"

Rules: one record per line; first word is the type; every field is key=value; wrap values with spaces in "..."; no JSON, no arrays, no nesting; repeat 'skill' rows for each skill; link with ids.`;

async function call(prompt, maxTokens) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: prompt }], temperature: 0.4, max_tokens: maxTokens }),
  });
  const j = await res.json();
  return { ms: Date.now() - t0, content: j.choices[0].message.content, tokens: j.usage.completion_tokens, finish: j.choices[0].finish_reason };
}

function scoreJSON(text) {
  let obj; try { obj = JSON.parse(text.replace(/^```json?\s*|\s*```$/g, "").trim()); } catch { return { parseOK: false, departments: 0, employees: 0, skills: 0 }; }
  let emp = 0, sk = 0; const depts = obj.departments || [];
  for (const d of depts) for (const e of (d.employees || [])) { emp++; sk += (e.skills || []).length; }
  return { parseOK: true, departments: depts.length, employees: emp, skills: sk };
}
function scoreRows(text) {
  const recs = parseRows(text);
  return {
    parseOK: recs.length > 0,
    departments: recs.filter(r => r.type === "department" && r.fields.id).length,
    employees: recs.filter(r => r.type === "employee" && r.fields.id).length,
    skills: recs.filter(r => r.type === "skill" && r.fields.value).length,
  };
}

async function runCell(label, prompt, scorer, maxTokens) {
  const rows = [];
  for (let i = 0; i < K; i++) {
    const r = await call(prompt, maxTokens);
    const s = scorer(r.content);
    rows.push({ ...r, ...s });
    console.log(`  ${label}[${i + 1}/${K}] ${s.parseOK ? "ok" : "PARSE-FAIL"} emp=${s.employees}/${TARGET.employees} tok=${r.tokens} ${r.ms}ms finish=${r.finish}`);
  }
  const n = rows.length;
  return {
    label,
    validRate: rows.filter(r => r.parseOK).length / n,
    completeRate: rows.filter(r => r.employees >= TARGET.employees).length / n,
    meanEmployeesRecovered: +(rows.reduce((a, r) => a + r.employees, 0) / n).toFixed(1),
    meanTokens: Math.round(rows.reduce((a, r) => a + r.tokens, 0) / n),
    meanMs: Math.round(rows.reduce((a, r) => a + r.ms, 0) / n),
    truncated: rows.filter(r => r.finish === "length").length,
  };
}

console.log(`# scenario A: generous budget (max_tokens=6000), K=${K}`);
const A_json = await runCell("JSON ", JSON_PROMPT, scoreJSON, 6000);
const A_rows = await runCell("ROWS ", ROWS_PROMPT, scoreRows, 6000);
console.log(`\n# scenario B: tight budget (max_tokens=900) — truncation resilience, K=${K}`);
const B_json = await runCell("JSON ", JSON_PROMPT, scoreJSON, 900);
const B_rows = await runCell("ROWS ", ROWS_PROMPT, scoreRows, 900);

console.log("\n" + JSON.stringify({ K, target: TARGET, model: MODEL, scenarioA: { json: A_json, rows: A_rows }, scenarioB: { json: B_json, rows: B_rows } }, null, 2));
