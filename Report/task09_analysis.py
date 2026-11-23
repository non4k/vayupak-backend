#!/usr/bin/env python3
"""
Task 09 Analysis Script - Read-Only
Extracts statistics from Legacy Snapshot JSONL files for audit report.
Does NOT modify any files. Outputs summary data to text files.
"""
import json
import os
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta

SNAPSHOT = r"C:\Vayupak-Migration-2026-11-17\SQL\Export\tb_files_snapshot_20261118.jsonl"
CATEGORY = r"C:\Vayupak-Migration-2026-11-17\SQL\Export\tb_files_category.jsonl"
DEPARTMENT = r"C:\Vayupak-Migration-2026-11-17\SQL\Export\tb_files_department.jsonl"
OUTDIR = r"c:\dev\vayupak-backend\Report\task09_data"

os.makedirs(OUTDIR, exist_ok=True)

# ---------------------------------------------------------------------------
# 1. Legacy Field Count - ALL unique keys across ALL records
# ---------------------------------------------------------------------------
all_keys = set()
record_count = 0
type_counter = Counter()
publish_counter = Counter()
null_counts = Counter()
date_samples = {}
publish_start_values = []
deleted_at_values = []
link_records = []
category_doc_counts = Counter()
department_doc_counts = Counter()
department_null_count = 0

# Track category_id -> (publish=1 count, publish=0 count)
category_publish = defaultdict(lambda: [0, 0])
department_publish = defaultdict(lambda: [0, 0])

# Sample values for date fields (first non-null of each)
date_field_samples = {}

with open(SNAPSHOT, "r", encoding="utf-8") as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except json.JSONDecodeError:
            continue
        record_count += 1
        all_keys.update(rec.keys())

        # Type distribution
        t = rec.get("type")
        type_counter[t] += 1

        # Publish distribution
        p = rec.get("publish")
        publish_counter[p] += 1

        # Null counts per field
        for k, v in rec.items():
            if v is None:
                null_counts[k] += 1

        # Date field samples (first 3 non-null values per field)
        for df in ["created_at", "updated_at", "date_file", "publish_start"]:
            v = rec.get(df)
            if v is not None and df not in date_field_samples:
                date_field_samples[df] = v
            if v is not None and len(date_field_samples.get(df, [])) < 3:
                if isinstance(date_field_samples[df], list):
                    date_field_samples[df].append(v)
                else:
                    date_field_samples[df] = [date_field_samples[df], v]

        # publish_start values (count non-null)
        ps = rec.get("publish_start")
        if ps is not None:
            publish_start_values.append(ps)

        # deleted_at values (all should be null)
        da = rec.get("deleted_at")
        deleted_at_values.append(da)

        # category document counts
        cid = rec.get("category_id")
        if cid is not None:
            category_doc_counts[cid] += 1
            p = rec.get("publish")
            if p == 1:
                category_publish[cid][0] += 1
            elif p == 0:
                category_publish[cid][1] += 1

        # department document counts
        did = rec.get("department_id")
        if did is None:
            department_null_count += 1
        else:
            department_doc_counts[did] += 1
            p = rec.get("publish")
            if p == 1:
                department_publish[did][0] += 1
            elif p == 0:
                department_publish[did][1] += 1

        # type=link records (safe fields only)
        if t == "link":
            link_records.append({
                "id": rec.get("id"),
                "filename": rec.get("filename"),
                "type": rec.get("type"),
                "source": rec.get("source"),
                "path": rec.get("path"),
                "old_filename": rec.get("old_filename"),
                "ext": rec.get("ext"),
                "number_new": rec.get("number_new"),
                "note": rec.get("note"),
            })

# Write legacy field count
with open(os.path.join(OUTDIR, "legacy_fields.txt"), "w", encoding="utf-8") as f:
    f.write(f"Total records: {record_count}\n")
    f.write(f"Total unique fields: {len(all_keys)}\n")
    f.write("Field names (sorted):\n")
    for k in sorted(all_keys):
        f.write(f"  {k}\n")

# Write type distribution
with open(os.path.join(OUTDIR, "type_distribution.txt"), "w", encoding="utf-8") as f:
    for t, c in type_counter.most_common():
        f.write(f"  type={t}: {c}\n")

# Write null counts
with open(os.path.join(OUTDIR, "null_counts.txt"), "w", encoding="utf-8") as f:
    for k in sorted(all_keys):
        f.write(f"  {k}: {null_counts.get(k, 0)} nulls\n")

# Write date field samples
with open(os.path.join(OUTDIR, "date_samples.txt"), "w", encoding="utf-8") as f:
    for df in ["created_at", "updated_at", "date_file", "publish_start"]:
        samples = date_field_samples.get(df, [])
        if isinstance(samples, str):
            samples = [samples]
        f.write(f"\n{df}:\n")
        for s in samples[:3]:
            f.write(f"  {s}\n")

# Write publish_start analysis
with open(os.path.join(OUTDIR, "publish_start.txt"), "w", encoding="utf-8") as f:
    f.write(f"Non-null publish_start count: {len(publish_start_values)}\n")
    f.write("First 5 values:\n")
    for v in publish_start_values[:5]:
        f.write(f"  {v}\n")

# Write deleted_at analysis
all_deleted_null = all(v is None for v in deleted_at_values)
with open(os.path.join(OUTDIR, "deleted_at.txt"), "w", encoding="utf-8") as f:
    f.write(f"Total deleted_at values: {len(deleted_at_values)}\n")
    f.write(f"All null: {all_deleted_null}\n")
    non_null = [v for v in deleted_at_values if v is not None]
    f.write(f"Non-null count: {len(non_null)}\n")

# Write link records
with open(os.path.join(OUTDIR, "link_records.txt"), "w", encoding="utf-8") as f:
    f.write(f"Total type=link records: {len(link_records)}\n")
    for r in link_records:
        f.write(f"  id={r['id']} filename={r['filename']} type={r['type']} source={r['source']} path={r['path']} old_filename={r['old_filename']} ext={r['ext']} number_new={r['number_new']} note={r['note']}\n")

# ---------------------------------------------------------------------------
# 2. Category Lookup - Load category JSONL
# ---------------------------------------------------------------------------
categories = []
with open(CATEGORY, "r", encoding="utf-8") as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
            categories.append(rec)
        except json.JSONDecodeError:
            pass

cat_ids_in_snapshot = set(category_doc_counts.keys())
cat_ids_in_lookup = {c["id"] for c in categories}

# Referential integrity: category_id in snapshot but not in lookup
missing_in_lookup = cat_ids_in_snapshot - cat_ids_in_lookup
# Lookup entries not referenced
unused_in_lookup = cat_ids_in_lookup - cat_ids_in_snapshot

with open(os.path.join(OUTDIR, "category_lookup.txt"), "w", encoding="utf-8") as f:
    f.write(f"Total categories in lookup: {len(categories)}\n")
    f.write(f"Category IDs referenced in snapshot: {len(cat_ids_in_snapshot)}\n")
    f.write(f"Category IDs in lookup but not referenced: {len(unused_in_lookup)}\n")
    f.write(f"Category IDs in snapshot but missing from lookup: {len(missing_in_lookup)}\n")
    f.write("\nDetail per category:\n")
    for c in sorted(categories, key=lambda x: x["id"]):
        cid = c["id"]
        doc_count = category_doc_counts.get(cid, 0)
        pub1, pub0 = category_publish.get(cid, [0, 0])
        f.write(f"  id={cid} title={c.get('title')} docs={doc_count} publish=1:{pub1} publish=0:{pub0}\n")
    if missing_in_lookup:
        f.write(f"\nMISSING IN LOOKUP (referenced in snapshot but not in category table): {sorted(missing_in_lookup)}\n")
    if unused_in_lookup:
        f.write(f"\nUNUSED IN LOOKUP (in category table but not referenced): {sorted(unused_in_lookup)}\n")

# ---------------------------------------------------------------------------
# 3. Department Lookup - Load department JSONL
# ---------------------------------------------------------------------------
departments = []
with open(DEPARTMENT, "r", encoding="utf-8") as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
            departments.append(rec)
        except json.JSONDecodeError:
            pass

dept_ids_in_snapshot = set(department_doc_counts.keys())
dept_ids_in_lookup = {d["id"] for d in departments}

missing_dept_lookup = dept_ids_in_snapshot - dept_ids_in_lookup
unused_dept_lookup = dept_ids_in_lookup - dept_ids_in_snapshot

total_docs_accounted = sum(department_doc_counts.values()) + department_null_count

with open(os.path.join(OUTDIR, "department_lookup.txt"), "w", encoding="utf-8") as f:
    f.write(f"Total departments in lookup: {len(departments)}\n")
    f.write(f"Department IDs referenced in snapshot (non-null): {len(dept_ids_in_snapshot)}\n")
    f.write(f"Department IDs in lookup but not referenced: {len(unused_dept_lookup)}\n")
    f.write(f"Department IDs in snapshot but missing from lookup: {len(missing_dept_lookup)}\n")
    f.write(f"Records with NULL department_id: {department_null_count}\n")
    f.write(f"Total accounted: {total_docs_accounted} (should equal {record_count})\n")
    f.write("\nDetail per department:\n")
    for d in sorted(departments, key=lambda x: x["id"]):
        did = d["id"]
        doc_count = department_doc_counts.get(did, 0)
        pub1, pub0 = department_publish.get(did, [0, 0])
        f.write(f"  id={did} title={d.get('title')} docs={doc_count} publish=1:{pub1} publish=0:{pub0}\n")
    f.write(f"\nNULL department records: {department_null_count}\n")
    if missing_dept_lookup:
        f.write(f"\nMISSING IN LOOKUP: {sorted(missing_dept_lookup)}\n")
    if unused_dept_lookup:
        f.write(f"\nUNUSED IN LOOKUP: {sorted(unused_dept_lookup)}\n")

# ---------------------------------------------------------------------------
# 4. Source field analysis for type=link
# ---------------------------------------------------------------------------
source_values = Counter()
for r in link_records:
    s = r["source"]
    source_values[s] += 1

with open(os.path.join(OUTDIR, "link_source_analysis.txt"), "w", encoding="utf-8") as f:
    f.write(f"Source field value distribution for type=link records:\n")
    for s, c in source_values.most_common():
        # Redact potential tokens/URLs - show type and length only
        if s is None:
            f.write(f"  source=NULL: {c}\n")
        else:
            s_str = str(s)
            is_url = s_str.startswith("http") or s_str.startswith("https")
            f.write(f"  source={('URL (redacted)' if is_url else s_str[:80])} len={len(s_str)} count={c}\n")

print("Analysis complete. Output in:", OUTDIR)
print(f"Records: {record_count}, Fields: {len(all_keys)}")
print(f"Categories: {len(categories)}, Departments: {len(departments)}")
print(f"Type distribution: {dict(type_counter)}")
print(f"Link records: {len(link_records)}")
print(f"All deleted_at null: {all_deleted_null}")
print(f"Department null count: {department_null_count}")
