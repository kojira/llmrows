// Script/transcript-level nesting benchmark (generic, fictional).
// show -> segments[] -> turns[] -> attachment{}  (4 levels; per-turn nested optional object).
// Generous budget (no truncation) so it isolates format cost/validity at "script" depth.
//
//   LLM_BASE=http://host:port/v1 MODEL=your-model K=3 MAX_TOKENS=16000 node benchmark/bench-transcript.mjs
import { parseRows } from "../parsers/parse.mjs";

const BASE = process.env.LLM_BASE || "http://localhost:8000/v1";
const MODEL = process.env.MODEL || "local-model";
const API_KEY = process.env.API_KEY || "sk-local";
const K = Number(process.env.K) || 3;
const MAX_TOKENS = Number(process.env.MAX_TOKENS) || 16000;
const T = { segments: 11, turns: 38 }; // intro(2) + 5 stories(6 each) + 4 bridges(1) + outro(2)

const TASK = `Write a fictional two-host tech-show transcript. Hosts: "host" (upbeat) and "cohost" (calm). Invent 5 short tech news stories.
Structure EXACTLY: 1 intro, then story1, bridge, story2, bridge, story3, bridge, story4, bridge, story5, then 1 outro (11 segments).
- intro: 2 turns. each story: 6 turns. each bridge: 1 turn. outro: 2 turns. (38 turns total)
- each turn: speaker (host|cohost), emotion (neutral|upbeat|curious|serious), text.
- in each story segment attach a slide to exactly 2 of its turns; asset one of slide_chip|slide_chart|slide_money|slide_map|slide_alert.
- each story segment has a source (url + outlet).`;

const JSON_PROMPT = `${TASK}

Output ONLY one JSON object (no prose, no code fence), shaped like:
{"show":{"title":".."},"segments":[
 {"id":"s1","type":"intro","headline":"..","turns":[{"speaker":"host","emotion":"upbeat","text":".."}]},
 {"id":"s2","type":"story","headline":"..","source":{"url":"..","outlet":".."},"turns":[{"speaker":"host","emotion":"curious","text":"..","attachment":{"kind":"slide","asset":"slide_chip"}}]},
 {"id":"s3","type":"bridge","headline":"..","turns":[{"speaker":"cohost","emotion":"neutral","text":".."}]}
]}`;

const ROWS_PROMPT = `${TASK}

Output ONLY LLMRows (no prose, no code fence). Use these records, exactly in key=value form:
show title="Two-Minute Roundup"
segment id=s1 type=intro headline="Today's five stories"
turn id=t1 segment=s1 speaker=host emotion=upbeat text="Welcome back!"
segment id=s2 type=story headline="A note on data"
source segment=s2 url="https://example.com/1" outlet="example.com"
turn id=t3 segment=s2 speaker=host emotion=curious text="First up, data ownership."
attachment turn=t3 kind=slide asset=slide_chip
segment id=s3 type=bridge headline="Next up"
turn id=t9 segment=s3 speaker=cohost emotion=neutral text="On to funding."

Rules: one record per line; first word is the type; every field is key=value; wrap values with spaces in "..."; NO JSON, NO nested objects, NO arrays; repeat turn/attachment rows; link with ids.`;

async function call(prompt) {
  const t0 = Date.now();
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", "Authorization": `Bearer ${API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages: [{ role: "user", content: prompt }], temperature: 0.4, max_tokens: MAX_TOKENS }),
  });
  const j = await res.json();
  return { ms: Date.now() - t0, content: j.choices[0].message.content, tokens: j.usage.completion_tokens, finish: j.choices[0].finish_reason };
}
function scoreJSON(text) {
  let o; try { o = JSON.parse(text.replace(/^```json?\s*|\s*```$/g, "").trim()); } catch (e) { return { parseOK: false, structOK: false, segments: 0, turns: 0, err: e.message.slice(0, 44) }; }
  const seg = o.segments || []; let turns = 0, ok = seg.length > 0;
  for (const s of seg) { const ts = s.turns || []; turns += ts.length; for (const t of ts) if (!t.speaker || !t.text || !t.emotion) ok = false; }
  return { parseOK: true, structOK: ok && seg.length >= T.segments && turns >= 34, segments: seg.length, turns };
}
function scoreRows(text) {
  const r = parseRows(text);
  const seg = r.filter(x => x.type === "segment" && x.fields.id);
  const turns = r.filter(x => x.type === "turn" && x.fields.id);
  const ok = turns.length > 0 && turns.every(t => t.fields.speaker && t.fields.text && t.fields.emotion);
  return { parseOK: r.length > 0, structOK: ok && seg.length >= T.segments && turns.length >= 34, segments: seg.length, turns: turns.length };
}
async function runCell(label, prompt, scorer) {
  const rows = [];
  for (let i = 0; i < K; i++) {
    const r = await call(prompt); const s = scorer(r.content); rows.push({ ...r, ...s });
    console.log(`  ${label}[${i + 1}/${K}] parse=${s.parseOK ? "ok" : "FAIL"} struct=${s.structOK ? "ok" : "bad"} seg=${s.segments}/${T.segments} turn=${s.turns}/${T.turns} tok=${r.tokens} ${r.ms}ms finish=${r.finish}${s.err ? " err=" + s.err : ""}`);
  }
  const n = rows.length;
  return { label, parseValidRate: +(rows.filter(r => r.parseOK).length / n).toFixed(2), structOKRate: +(rows.filter(r => r.structOK).length / n).toFixed(2), meanTokens: Math.round(rows.reduce((a, r) => a + r.tokens, 0) / n), meanMs: Math.round(rows.reduce((a, r) => a + r.ms, 0) / n), truncated: rows.filter(r => r.finish === "length").length };
}
console.log(`# transcript-level nesting (max_tokens=${MAX_TOKENS}), K=${K}`);
const json = await runCell("JSON ", JSON_PROMPT, scoreJSON);
const rows = await runCell("ROWS ", ROWS_PROMPT, scoreRows);
console.log("\n" + JSON.stringify({ K, maxTokens: MAX_TOKENS, target: T, model: MODEL, json, rows }, null, 2));
