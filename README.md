# LLMRows

**A simple, row-based format for structured output from LLMs.**

LLMRows is an alternative to JSON for cases where a language model must produce
structured data. It is designed to be **easy for an LLM to generate** and
**easy for a parser to recover line by line** — even when the output is
truncated.

```
item id=i1 name="Laptop cooling sheet"
tag item=i1 value=reusable
tag item=i1 value=thin
rel from=i1 type=compatible_with to=laptop
```

- One line = one record. The first word is the record type.
- Fields are `key=value`. Quote values that contain spaces.
- No nested objects, no arrays. Lists are repeated rows. Relationships use IDs.

---

## Why not JSON?

JSON asks the model to hold a lot of structure in its head at once: balanced
braces and brackets, commas in the right places, escaped quotes, and deep
nesting. A single mistake anywhere makes the whole document unparseable, and a
truncated response (hitting a token limit) is almost always invalid.

LLMRows removes that burden:

| Problem with JSON | How LLMRows helps |
| --- | --- |
| Deep nesting is hard to keep consistent | The format is flat. No nesting, ever. |
| One syntax error breaks the whole document | Each line is independent. Bad lines are skipped; good lines survive. |
| Truncation → invalid JSON (zero usable records) | Truncation only loses the last partial line. Everything before it still parses. |
| Escaping quotes/brackets inside strings | Values are plain; only wrap in `"..."` when they contain spaces. |

**LLMRows is not automatically cheaper.** Token cost is decided by the *shape*
of the data, not the format. For regular, homogeneous, list-heavy records, JSON
arrays are actually more compact than repeated rows — see
[BENCHMARK.md](BENCHMARK.md), where direct JSON used ~1.5× fewer tokens than
LLMRows on an org-chart task. LLMRows tends to break even or win on tokens only
for **irregular / relational / graph-like** data.

What LLMRows reliably buys you is **robustness**: line-independent parsing and,
above all, **graceful degradation under truncation** — in the same benchmark, a
cut-off JSON response yielded *0* usable records while a cut-off LLMRows response
still recovered ~21 of 24. Reach for it when output may be long or near the
token limit, when you stream and want usable partial results, or when the model
is error-prone with nested JSON.

The trade-off: LLMRows cannot express arbitrary nested structures directly. You
model relationships with **IDs** and lists with **repeated rows**, then rebuild
the nested shape (e.g. JSON) in your code after parsing.

---

## The format

### Rules

1. Output **only** LLMRows. No prose, no explanations, no code fences.
2. One line is one record.
3. The **first word** of a line is the **record type**.
4. Every other token is `key=value`.
5. Quote a value with `"..."` if it contains spaces.
6. Do **not** use JSON. Do **not** write nested objects or arrays.
7. Use **repeated rows** for lists.
8. Use **IDs** to connect related records.

### Shape

```
record_type key=value key=value ...
```

### Grammar (informal)

```
document   = line*
line       = type ws field*                     ; blank lines are ignored
type       = token                              ; first word on the line
field      = key "=" value
key        = token                              ; letters, digits, underscore
value      = quoted | bare
quoted     = '"' char* '"'                       ; may contain spaces; no embedded '"'
bare       = token                              ; no spaces
token      = one or more non-space characters
ws         = one or more spaces
```

Notes:
- Keys are unique within a line. If a key repeats, the last one wins (or treat
  it as an error — parser's choice).
- A value that needs a literal double quote should avoid it; use a different
  quoting convention in your domain (for example, Japanese 「」 for dialogue).
- Parsers should **skip lines they cannot parse** rather than fail the whole
  document. This is what makes truncated output recoverable.

---

## Lists — use repeated rows, not arrays

**Bad** (array):

```
item id=i1 tags=[reusable,thin,portable]
```

**Good** (repeated rows):

```
item id=i1 name="Cooling sheet"
tag item=i1 value=reusable
tag item=i1 value=thin
tag item=i1 value=portable
```

## Relationships — use IDs, not nesting

**Bad** (nested object):

```
person id=p1 company={id:c1,name:"Example Inc."}
```

**Good** (separate records linked by ID):

```
person id=p1 name="Taro Yamada"
company id=c1 name="Example Inc."
rel from=p1 type=works_at to=c1
```

---

## Defining record types in a prompt

Tell the model exactly which record types it may emit. **Show concrete
`key=value` examples** — this matters (see [PROMPTING.md](PROMPTING.md)).

A schema-like list of field names, e.g.

```
Records:
person id name role?
company id name
rel from type to confidence?
```

is a compact *description*, but many models read it as a **table header** and
then emit space-separated columns instead of `key=value`. Prefer showing a real
example row for each type:

```
person id=p1 name="Taro Yamada" role=engineer
company id=c1 name="Example Inc."
rel from=p1 type=works_at to=c1 confidence=0.9
```

Only use the record types you define. Fields marked `?` are optional.

---

## Recovering to JSON

After parsing rows into records, rebuild whatever nested shape you need. A
typical flow:

1. Parse each line into `{ type, fields }`, skipping unparseable lines.
2. Index records by `id`.
3. Attach child records to parents using the ID fields (`item=`, `scene=`,
   `from=`/`to=`, etc.).
4. Fold repeated rows into arrays.

Reference parsers are provided:

- [`parsers/parse.mjs`](parsers/parse.mjs) — JavaScript
- [`parsers/parse.py`](parsers/parse.py) — Python

Both return a flat list of records; assembling the domain object is a few lines
on top (see the examples).

---

## Examples

- [`examples/01-basic.llmrows`](examples/01-basic.llmrows) — records, tags, relations
- [`examples/02-lists.llmrows`](examples/02-lists.llmrows) — lists as repeated rows
- [`examples/03-relationships.llmrows`](examples/03-relationships.llmrows) — people & companies via IDs
- [`examples/04-dialogue-transcript.llmrows`](examples/04-dialogue-transcript.llmrows) — a real, nested-looking artifact (a two-host show transcript) expressed in flat rows

---

## Benchmark

[BENCHMARK.md](BENCHMARK.md) reports reproducible JSON-vs-LLMRows experiments.
The headline result, on a **6-level heterogeneous** structure with a **generous
budget** (so nothing truncates — failures are purely structural):

| Format  | Parse-valid |
| ------- | ----------- |
| direct JSON | **40%** (6/10 responses were invalid JSON — unbalanced nesting, not truncation) |
| LLMRows | **100%** |

That is the whole point: as nesting gets deep and heterogeneous, an LLM's JSON
**parse-validity collapses**, while flat `key=value` rows have no braces to
balance and stay valid. On shallow, regular data JSON is fine and often more
compact — see the full write-up and the truncation-resilience results in
[BENCHMARK.md](BENCHMARK.md).

## Status

LLMRows is an open, evolving convention — not a standards-body specification.
Feedback and examples are welcome. Released into the public domain under
[CC0 1.0](LICENSE); use it, teach it, and build on it freely.
