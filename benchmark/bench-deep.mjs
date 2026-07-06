// Deep-nesting benchmark: isolates "complex structure breaks JSON" from truncation.
// Generous budget (nothing truncates) on a 6-level heterogeneous org tree; measures
// parse-validity and structural correctness for direct JSON vs LLMRows.
//
//   LLM_BASE=http://host:port/v1 MODEL=your-model K=10 node benchmark/bench-deep.mjs
import { parseRows } from "../parsers/parse.mjs";

const BASE = process.env.LLM_BASE || "http://localhost:8000/v1";
const MODEL = process.env.MODEL || "local-model";
const API_KEY = process.env.API_KEY || "sk-local";
const K = Number(process.env.K) || 10;
const T = { teams: 8, members: 24, okrs: 16 };

const TASK = `Invent a fictional company org tree with EXACTLY this structure and counts:
- company: { name }
- exactly 2 divisions, each: { id, name }
- each division has exactly 2 departments, each: { id, name, budget: { amount, currency } }   (4 departments)
- each department has exactly 2 teams, each: { id, name, lead (a member id in that team) }       (8 teams)
- each team has exactly 3 members (24 members) and exactly 2 okrs (16 okrs).
- each member: { id, name, title, skills (exactly 3), contact: { email, location: { city, country } } }
- each okr: { objective, keyResults (exactly 2 strings) }`;

const JSON_PROMPT = `${TASK}

Output ONLY one JSON object (no prose, no code fence) with this nested shape:
{"company":{"name":".."},"divisions":[{"id":"..","name":"..","departments":[{"id":"..","name":"..","budget":{"amount":0,"currency":".."},"teams":[{"id":"..","name":"..","lead":"..","members":[{"id":"..","name":"..","title":"..","skills":["..","..",".."],"contact":{"email":"..","location":{"city":"..","country":".."}}}],"okrs":[{"objective":"..","keyResults":["..",".."]}]}]}]}]}`;

const ROWS_PROMPT = `${TASK}

Output ONLY LLMRows (no prose, no code fence). Use these records, exactly in key=value form:
company name="Acme"
division id=dv1 name="Products"
department id=dp1 division=dv1 name="Platform" budget_amount=1200000 budget_currency=USD
team id=t1 department=dp1 name="Core" lead=m1
member id=m1 team=t1 name="Taro" title="Engineer" email="taro@acme.test" city="Tokyo" country="JP"
skill member=m1 value="Go"
okr id=o1 team=t1 objective="Ship v2"
keyresult okr=o1 value="Cut latency 30%"

Rules: one record per line; first word is the type; every field is key=value; wrap values with spaces in "..."; NO JSON, NO nested objects, NO arrays; repeat skill/keyresult rows; link everything with ids.`;

async function call(prompt, maxTokens) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: prompt }], temperature: 0.4, max_tokens: maxTokens }),
  });
  const j = await res.json();
  return { ms: Date.now() - t0, content: j.choices[0].message.content, tokens: j.usage.completion_tokens, finish: j.choices[0].finish_reason };
}

function scoreJSON(text) {
  let o; try { o = JSON.parse(text.replace(/^```json?\s*|\s*```$/g, "").trim()); } catch (e) { return { parseOK: false, structOK: false, members: 0, teams: 0, err: e.message.slice(0, 46) }; }
  let members = 0, teams = 0, okrs = 0, deepOK = true;
  for (const dv of (o.divisions || [])) for (const dp of (dv.departments || [])) for (const t of (dp.teams || [])) {
    teams++; okrs += (t.okrs || []).length;
    for (const m of (t.members || [])) { members++; if (!(m.contact?.location?.city) || (m.skills || []).length !== 3) deepOK = false; }
  }
  return { parseOK: true, structOK: members === T.members && teams === T.teams && okrs === T.okrs && deepOK, members, teams };
}
function scoreRows(text) {
  const r = parseRows(text);
  const members = r.filter(x => x.type === "member" && x.fields.id);
  const teams = r.filter(x => x.type === "team" && x.fields.id);
  const okrs = r.filter(x => x.type === "okr" && x.fields.id);
  const deepOK = members.length > 0 && members.every(m => m.fields.city && m.fields.country);
  return { parseOK: r.length > 0, structOK: members.length === T.members && teams.length === T.teams && okrs.length === T.okrs && deepOK, members: members.length, teams: teams.length };
}

async function runCell(label, prompt, scorer) {
  const rows = [];
  for (let i = 0; i < K; i++) {
    const r = await call(prompt, 8000);
    const s = scorer(r.content);
    rows.push({ ...r, ...s });
    console.log(`  ${label}[${i + 1}/${K}] parse=${s.parseOK ? "ok" : "FAIL"} struct=${s.structOK ? "ok" : "bad"} m=${s.members}/${T.members} t=${s.teams}/${T.teams} tok=${r.tokens} ${r.ms}ms finish=${r.finish}${s.err ? " err=" + s.err : ""}`);
  }
  const n = rows.length;
  return {
    label,
    parseValidRate: +(rows.filter(r => r.parseOK).length / n).toFixed(3),
    structOKRate: +(rows.filter(r => r.structOK).length / n).toFixed(3),
    meanTokens: Math.round(rows.reduce((a, r) => a + r.tokens, 0) / n),
    meanMs: Math.round(rows.reduce((a, r) => a + r.ms, 0) / n),
    truncated: rows.filter(r => r.finish === "length").length,
  };
}

console.log(`# deep-nesting benchmark (generous budget max_tokens=8000), K=${K}`);
const json = await runCell("JSON ", JSON_PROMPT, scoreJSON);
const rows = await runCell("ROWS ", ROWS_PROMPT, scoreRows);
console.log("\n" + JSON.stringify({ K, target: T, model: MODEL, json, rows }, null, 2));
