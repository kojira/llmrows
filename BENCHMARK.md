# Benchmark: JSON vs LLMRows

LLMRows exists to **avoid output failures on complex structures**, not to save
tokens. These reproducible experiments (one open model, `qwen3.6-35b-a3b` via
vLLM, `temperature=0.4`) show where that matters — and, honestly, where it
doesn't.

## Benchmark 1 — deep, heterogeneous nesting (the point of LLMRows)

A **6-level, heterogeneous** org tree, generated with a **generous token budget**
so that *nothing truncates* — any JSON failure here is purely structural (the
model cannot keep deeply nested braces/brackets balanced):

```
company
└─ division                (×2)
   └─ department            (×2)   { budget: { amount, currency } }
      └─ team               (×2)   { lead, okrs: [ { objective, keyResults: [..] } ] }
         └─ member          (×3)   { skills: [..], contact: { email, location: { city, country } } }
```

Target: 8 teams, 24 members, 16 OKRs. `K = 10` runs per format, `max_tokens = 8000`.

| Format  | Parse-valid | Fully correct | Truncated | Mean tokens | Mean latency |
| ------- | ----------- | ------------- | --------- | ----------- | ------------ |
| **JSON**    | **4 / 10 (40%)** | 1 / 10 | 0 / 10 | 1962 | 38.8 s |
| **LLMRows** | **10 / 10 (100%)** | 3 / 10 | 0 / 10 | 2390 | 47.6 s |

**Every JSON failure was `finish=stop` with `Expected ',' or ']' after array
element` — the model finished writing but produced invalid JSON.** Six of ten
JSON responses were unparseable garbage from nesting complexity alone. Of the
four that parsed, three had quietly bailed out at half the structure (12/24
members) to stay valid; only one was both valid and complete.

Every LLMRows response parsed. (Exact counts are a separate, model-level
instruction-following challenge — both formats often miscounted members — but
LLMRows output is always *recoverable* into records, whereas invalid JSON is
unusable.)

> Takeaway: as nesting depth and heterogeneity grow, **direct JSON parse-validity
> collapses (here to 40%) while LLMRows stays at 100%**. Flat `key=value` rows
> have no braces to balance, so the whole class of "unbalanced structure" errors
> disappears. This is the reason to use LLMRows.

Reproduce: [`benchmark/bench-deep.mjs`](benchmark/bench-deep.mjs).

## Benchmark 2 — regular, list-heavy data (the honest counterpoint)

A flat org chart (6 departments × 4 employees × 3 skills). This shape is
*JSON-favorable*. `K = 8`.

**Generous budget (`max_tokens = 6000`):**

| Format  | Valid | Complete | Mean tokens | Mean latency |
| ------- | ----- | -------- | ----------- | ------------ |
| JSON    | 8/8   | 8/8      | **929**     | **18.3 s**   |
| LLMRows | 8/8   | 8/8      | 1385        | 27.5 s       |

When the structure is shallow and regular and there is room to finish, **both
are 100% valid and JSON is ~1.5× more compact and faster** — a JSON `skills`
array beats three repeated `skill …` rows. Do not adopt LLMRows expecting fewer
tokens here.

**Tight budget (`max_tokens = 900`, truncation forced on both):**

| Format  | Parseable | Mean records recovered |
| ------- | --------- | ---------------------- |
| JSON    | **0/8**   | 0 / 24                 |
| LLMRows | 8/8       | **21 / 24**            |

Even on JSON-favorable data, once you hit the token wall JSON yields **zero**
usable records while LLMRows recovers most of them, line by line.

## Benchmark 3 — script/transcript nesting (moderate depth, the size story)

A two-host show transcript: `show → segments[] → turns[] → attachment{}` (4
levels, with a nested optional object per turn). A 5-story episode = 11 segments,
38 turns. Run with a **generous budget so nothing truncates** (`max_tokens =
16000`, `K = 3`) to isolate format cost at "script" depth.

| Format  | Parse-valid | Structurally correct | Mean tokens | Mean latency |
| ------- | ----------- | -------------------- | ----------- | ------------ |
| JSON    | 3/3         | 3/3                  | **2312**    | 45.6 s       |
| LLMRows | 3/3         | 3/3                  | **1278**    | 25.4 s       |

At this depth, **given enough budget, JSON does not structurally break** — 4
levels is not the 6-level collapse of Benchmark 1. But here **LLMRows is ~1.8×
more compact** (and faster): a turn's nested `attachment` object and the
`"turns":[ … ]` wrappers cost braces that flat rows don't pay.

That size gap is the whole point at script depth. Real scripts have long,
content-rich turns; their **JSON balloons past the model's token/context limit
and truncates → invalid**, exactly the failure that motivated this repo. LLMRows,
at roughly half the size, stays inside the same budget and completes. So at
script depth LLMRows helps by **fitting** (compactness → no truncation), whereas
at extreme depth (Benchmark 1) it helps by **not collapsing structurally**. Two
faces of the same goal: avoiding complex-output failures.

Reproduce: [`benchmark/bench-transcript.mjs`](benchmark/bench-transcript.mjs).

## When to use which

| Situation | Prefer |
| --- | --- |
| Shallow, regular, comfortably fits budget | **JSON** (valid and cheaper) |
| **Deep / heterogeneous / relational nesting** | **LLMRows** (JSON parse-validity collapses) |
| Output may be long or near the token limit | **LLMRows** (graceful truncation) |
| Streaming, want usable partial results | **LLMRows** (line-independent) |
| Model is error-prone with nested JSON | **LLMRows** |

## Caveats

One model, three tasks, small `K` — directional, not definitive. Stronger models
and shallower schemas will raise JSON's validity; deeper and more heterogeneous
schemas will lower it further. Run the scripts against your own model and data
before deciding: [`benchmark/bench-deep.mjs`](benchmark/bench-deep.mjs),
[`benchmark/bench-transcript.mjs`](benchmark/bench-transcript.mjs),
[`benchmark/bench.mjs`](benchmark/bench.mjs).
