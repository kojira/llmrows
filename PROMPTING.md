# Prompting an LLM to emit LLMRows

This guide collects practical advice for getting reliable LLMRows output from a
model. It is based on real runs against open models.

## 1. Show concrete `key=value` examples — do not just list field names

The single most important lesson.

If you define record types as a bare list of field names:

```
Records:
scene id type headline bg
line id scene char emotion text
```

many models read this as a **table header** and respond with **positional,
space-separated columns** — dropping the `key=` entirely:

```
segment id type headline topic
s1 intro "Today's stories" news            ← wrong: no key=value
turn id segment speaker emotion text
t1 s1 host upbeat "Hello!"                 ← wrong
```

Instead, show a real example row for **each** record type, in the exact
`key=value` shape you want:

```
Emit only these records, exactly in this key=value form:

show title="Two-Minute Roundup"
segment id=s1 type=intro headline="Today's three stories"
segment id=s2 type=story headline="A note on data sharing" topic=ai
source segment=s2 url="https://example.com/1" outlet="example.com"
turn id=t1 segment=s1 speaker=host emotion=upbeat text="Here are today's three!"
attachment turn=t1 kind=slide asset=slide_chip
```

Models follow the example form far more reliably than a schema description.

## 2. State the rules briefly, then trust the examples

A short rule block plus examples beats a long prose specification:

```
Output rules:
- Output only these rows. No prose, no code fences.
- One line per record. First word is the record type.
- Every field is key=value. Wrap a value in "..." if it has spaces.
- No JSON, no nesting, no arrays. Repeat rows for lists. Link with IDs.
```

## 3. Constrain enumerations inline

List the allowed values right where they are used:

```
- type is one of: intro | story | bridge | outro
- emotion is one of: neutral | upbeat | curious | serious | excited
- asset is one of: slide_chip | slide_chart | slide_money | slide_map | ...
```

Even without grammar-level enforcement, models pick from an inline list well.
Validate and, where possible, auto-repair afterward.

## 4. Keep values quote-safe

Pick a quoting convention that avoids embedded `"`. For natural-language text
(dialogue, titles), instruct the model to use language-native quotes (for
example Japanese 「」) instead of ASCII double quotes, so `text="..."` never
contains a stray `"`.

## 5. Do not force JSON at the same time

Do not set a JSON response format (`response_format: json_object` /
`json_schema`) when asking for LLMRows — that pulls the model back toward JSON.
Request plain text and parse the rows yourself.

## 6. Parse defensively

- Skip any line you cannot parse (this is what makes truncated output usable).
- Validate required fields after assembly; auto-repair or re-ask only for the
  records that are actually wrong.
- Because each row is independent, a single bad row costs you one record, not
  the whole document.

## What LLMRows actually buys you here

- **No brace/bracket balancing** → far fewer whole-document syntax failures.
- **Line-independent** → truncation loses only the last partial line; every
  earlier row still parses into a usable record. (In an org-chart benchmark, a
  truncated JSON response gave 0 usable records; a truncated LLMRows response
  still recovered ~21 of 24 — see [BENCHMARK.md](BENCHMARK.md).)
- **Not necessarily fewer tokens.** For regular, list-heavy data JSON can be
  more compact; LLMRows wins on tokens mainly for irregular/relational data.
  Choose it for robustness, not to save tokens by default.
