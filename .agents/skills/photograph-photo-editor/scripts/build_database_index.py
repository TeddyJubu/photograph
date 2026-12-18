#!/usr/bin/env python3
"""Regenerate references/database-index.md from the SQLite knowledge base and
the single-source-of-truth MAPPING in scripts/query_kb.py.

Usage:
  python3 scripts/build_database_index.py [--out PATH]
"""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPT_DIR.parent
DEFAULT_DB = SKILL_DIR / "resources" / "photo-editing-database.sqlite"
DEFAULT_OUT = SKILL_DIR / "references" / "database-index.md"

sys.path.insert(0, str(SCRIPT_DIR))
import query_kb  # noqa: E402


def escape_cell(text):
    return str(text).replace("|", "\\|").replace("\n", " ").strip()


def build_index(db_path):
    con = sqlite3.connect(db_path.resolve().as_uri() + "?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        entries = con.execute("SELECT id, name, kind, level, topics FROM entries ORDER BY id").fetchall()
        topics = con.execute("SELECT id, name, gaps FROM topics ORDER BY id").fetchall()
        steps_n = con.execute("SELECT COUNT(*) FROM steps").fetchone()[0]
        mistakes_n = con.execute("SELECT COUNT(*) FROM mistakes").fetchone()[0]
        sources_n = con.execute("SELECT COUNT(*) FROM sources").fetchone()[0]
    finally:
        con.close()

    db_ids = {e["id"] for e in entries}
    mapped_ids = set(query_kb.MAPPING)
    unmapped = sorted(db_ids - mapped_ids)
    unknown = sorted(mapped_ids - db_ids)
    if unmapped or unknown:
        raise SystemExit(f"Mapping mismatch: unmapped={unmapped} unknown={unknown}")

    by_pass = {p: {"total": 0, "native": 0, "partial": 0, "principle": 0, "external-only": 0} for p in range(10)}
    by_sup = {level: 0 for level in query_kb.SUPPORT_LEVELS}
    topic_counts = {t["id"]: 0 for t in topics}
    rows_md = []
    for e in entries:
        eid = e["id"]
        pnum, sup, note = query_kb.MAPPING[eid]
        by_pass[pnum]["total"] += 1
        by_pass[pnum][sup] += 1
        by_sup[sup] += 1
        tids = json.loads(e["topics"])
        for tid in tids:
            topic_counts[tid] += 1
        rows_md.append(
            f"| {eid} | {escape_cell(e['name'])} | {e['kind']} | {e['level']} | "
            f"{', '.join(tids)} | {pnum} | `{sup}` | {escape_cell(note)} |"
        )

    total_gaps = 0
    gap_lines = []
    for t in topics:
        gaps = json.loads(t["gaps"])
        total_gaps += len(gaps)
        gap_lines.append(f"### {t['id']} — {t['name']} ({len(gaps)} gaps)\n")
        for gap in gaps:
            gap_lines.append(f"- {gap}")
        gap_lines.append("")

    lines = [
        "# Photograph Knowledge Base — Complete Database Index",
        "",
        "Generated from `resources/photo-editing-database.sqlite` and synchronized 1:1 with `scripts/query_kb.py`. "
        "Every one of the **217 entries (`E-001`–`E-217`)** is listed with its database metadata, assigned iterative "
        "pass (0–9), and Photograph Recipe v2 / CLI mapping.",
        "",
        "Regenerate after changing the mapping or database:",
        "",
        "```bash",
        "python3 scripts/build_database_index.py",
        "```",
        "",
        "Query full steps, settings, mistakes, and source citations on demand with:",
        "",
        "```bash",
        "python3 scripts/query_kb.py entry E-041",
        "python3 scripts/query_kb.py pass 2 --mistakes-only",
        "python3 scripts/query_kb.py search \"skin tone\"",
        "```",
        "",
        "> Context tip: this full table is a human/offline reference. Agents should prefer `query_kb.py pass/search/entry` "
        "and load [pass-playbook.md](./pass-playbook.md) plus only the current pass file under [passes/](./passes/).",
        "",
        "## Database totals",
        "",
        "| Table | Count |",
        "| --- | ---: |",
        f"| Entries | {len(entries)} |",
        f"| Topics | {len(topics)} |",
        f"| Steps | {steps_n} |",
        f"| Mistakes | {mistakes_n} |",
        f"| Sources | {sources_n} |",
        f"| Research gaps | {total_gaps} |",
        "",
        "## Entries by Pass (0–9)",
        "",
        "| Pass | Name | Entries | native | partial | principle | external-only |",
        "| ---: | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for p in range(10):
        d = by_pass[p]
        lines.append(
            f"| {p} | {query_kb.PASS_NAMES[p]} | {d['total']} | {d['native']} | {d['partial']} | {d['principle']} | {d['external-only']} |"
        )
    lines.append(
        f"| **Total** | **All passes** | **{len(entries)}** | **{by_sup['native']}** | **{by_sup['partial']}** | "
        f"**{by_sup['principle']}** | **{by_sup['external-only']}** |"
    )
    lines += [
        "",
        "## Photograph support levels",
        "",
        "| Level | Count | Meaning |",
        "| --- | ---: | --- |",
        f"| `native` | {by_sup['native']} | Directly controllable in Photograph Recipe v2 / CLI (within stated caps such as 10 mask slots or 48 spots). |",
        f"| `partial` | {by_sup['partial']} | Approximated with Photograph controls; a named tool, mode, or profile database is missing. |",
        f"| `principle` | {by_sup['principle']} | Editorial, aesthetic, or judgment principle governing how Photograph is used rather than a dedicated slider. |",
        f"| `external-only` | {by_sup['external-only']} | Outside Photograph's single-frame engine (HDR merge, focus stacking, panorama stitch, compositing, Liquify, Generative Fill, ICC/CMYK print proofing, hardware calibration). |",
        "",
        "## Entries by Topic",
        "",
        "| Topic | Name | Entries |",
        "| --- | --- | ---: |",
    ]
    for t in topics:
        lines.append(f"| {t['id']} | {t['name']} | {topic_counts[t['id']]} |")
    lines += [
        "",
        "## Complete entry table (E-001 – E-217)",
        "",
        "| ID | Name | Kind | Level | Topics | Pass | Photograph Support | Photograph Mapping / Note |",
        "| --- | --- | --- | --- | --- | ---: | --- | --- |",
    ]
    lines.extend(rows_md)
    lines += [
        "",
        f"## Recorded Research Gaps ({total_gaps} across {len(topics)} topics)",
        "",
    ]
    lines.extend(gap_lines)
    return "\n".join(lines).rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB, help="SQLite database path")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output Markdown path")
    args = parser.parse_args()
    if not args.db.is_file():
        raise SystemExit(f"Database not found: {args.db}")
    text = build_index(args.db.resolve())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(text, encoding="utf-8")
    print(f"Wrote {args.out} ({len(text.encode('utf-8'))} bytes)")


if __name__ == "__main__":
    main()
