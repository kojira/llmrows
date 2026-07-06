"""Reference LLMRows parser (Python, standard library only).

    from parse import parse_rows, index_by_id, group_by
    records = parse_rows(llm_text)   # list of {"type": str, "fields": dict}

parse_rows is defensive: unparseable lines (including a truncated final line)
are skipped, so partial output still yields all the records that did parse.
"""
import re
from collections import defaultdict

_FIELD = re.compile(r'([A-Za-z0-9_]+)=("([^"]*)"|(\S+))')


def parse_line(line):
    """Parse one line into {"type", "fields"} or None if it is not a record."""
    trimmed = line.strip()
    if not trimmed or trimmed.startswith("#"):
        return None
    parts = trimmed.split(None, 1)
    rtype = parts[0]
    rest = parts[1] if len(parts) > 1 else ""
    fields = {}
    for m in _FIELD.finditer(rest):
        fields[m.group(1)] = m.group(3) if m.group(3) is not None else m.group(4)
    return {"type": rtype, "fields": fields}


def parse_rows(text):
    """Parse a full LLMRows document into a flat list of records."""
    out = []
    for line in str(text).splitlines():
        rec = parse_line(line)
        if rec:
            out.append(rec)
    return out


def index_by_id(records, id_key="id"):
    """Index records that carry an id field: {id: record}."""
    return {r["fields"][id_key]: r for r in records if id_key in r["fields"]}


def group_by(records, key="type"):
    """Group records by type (or by a field value)."""
    g = defaultdict(list)
    for r in records:
        g[r["type"] if key == "type" else r["fields"].get(key)].append(r)
    return dict(g)


if __name__ == "__main__":
    import json
    sample = (
        'person id=p1 name="Taro Yamada" role=engineer\n'
        'company id=c1 name="Example Inc."\n'
        'rel from=p1 type=works_at to=c1 confidence=0.98'
    )
    print(json.dumps(parse_rows(sample), ensure_ascii=False, indent=2))
