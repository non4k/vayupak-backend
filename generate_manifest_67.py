#!/usr/bin/env python3
"""
Task 67 Phase B (fast) — Generate Copy Manifest
Reads snapshot JSONL directly, extracts unique matched file paths,
verifies each exists on source, records file size.
SHA256 is deferred to Phase C (copy) and Phase D (verify).

SHA256 is NOT computed here to avoid the ~hour-long sequential hashing
of ~12 GB across 16,074 files. Instead:
- Phase C copies each file and computes SHA256 of source + destination.
- Phase D re-verifies all SHA256 hashes.
"""

import json
import os
import sys

sys.stdout.reconfigure(line_buffering=True)

SNAPSHOT_PATH = "C:/Vayupak-Migration-2026-11-17/SQL/Export/tb_files_snapshot_20261118.jsonl"
SOURCE_ROOT = "Z:/db-vayupak/main/files"
MANIFEST_PATH = "C:/dev/vayupak-backend/copy_manifest_67.json"

EXPECTED_MATCHED = 16074
EXPECTED_MISSING = 26
EXPECTED_INVALID = 0
EXPECTED_ZERO_BYTE = 0


def main():
    # Step 1: Read snapshot and extract unique non-NULL file_path values
    print("Reading snapshot JSONL...")
    snapshot_paths = []
    null_count = 0
    total_records = 0

    with open(SNAPSHOT_PATH, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            total_records += 1
            rec = json.loads(line)
            path = rec.get('path')
            if path is None:
                null_count += 1
            else:
                snapshot_paths.append(path)

    print(f"  Total records: {total_records}")
    print(f"  NULL paths: {null_count}")
    print(f"  Non-NULL paths: {len(snapshot_paths)}")

    # Step 2: Get unique paths (preserve order)
    unique_paths = list(dict.fromkeys(snapshot_paths))
    print(f"  Unique paths: {len(unique_paths)}")

    if len(snapshot_paths) != 16104:
        print(f"WARNING: Expected 16,104 non-NULL paths, got {len(snapshot_paths)}")
    if len(unique_paths) != 16100:
        print(f"WARNING: Expected 16,100 unique paths, got {len(unique_paths)}")

    # Step 3: Verify each unique path exists on source (fast: no hashing)
    print("\nVerifying files on source...")
    manifest = []
    matched_count = 0
    missing_count = 0
    invalid_count = 0
    zero_byte_count = 0

    for i, path in enumerate(unique_paths):
        parts = path.split('/')
        if len(parts) != 3 or parts[0] != 'main' or parts[1] != 'files':
            invalid_count += 1
            print(f"  INVALID [{i}]: {path}")
            continue

        filename = parts[2]
        if '..' in filename or '/' in filename or '\\' in filename:
            invalid_count += 1
            print(f"  PATH TRAVERSAL [{i}]: {path}")
            continue

        source_full = os.path.join(SOURCE_ROOT, filename)

        if not os.path.isfile(source_full):
            missing_count += 1
            print(f"  MISSING [{i}]: {path} -> {source_full}")
            continue

        file_size = os.path.getsize(source_full)
        if file_size == 0:
            zero_byte_count += 1
            print(f"  ZERO_BYTE [{i}]: {path}")
            continue

        dest_full = os.path.join("C:/dev/vayupak-storage/main/files", filename)

        manifest.append({
            "relative_path": path,
            "source_full_path": source_full,
            "destination_full_path": dest_full,
            "filename": filename,
            "file_size": file_size,
            # source_sha256 deferred to Phase C
        })
        matched_count += 1

        if (i + 1) % 2000 == 0:
            print(f"  Processed {i + 1}/{len(unique_paths)} unique paths, matched: {matched_count}")

    print(f"\n  Matched: {matched_count}")
    print(f"  Missing: {missing_count}")
    print(f"  Invalid: {invalid_count}")
    print(f"  Zero-byte: {zero_byte_count}")

    # Validate against Report 66 expectations
    if matched_count != EXPECTED_MATCHED:
        print(f"\nERROR: Expected {EXPECTED_MATCHED} unique matched files, got {matched_count}")
        print("Stopping per Phase A requirement - do not proceed with copy.")
        sys.exit(1)

    if missing_count != EXPECTED_MISSING:
        print(f"\nWARNING: Expected {EXPECTED_MISSING} missing files, got {missing_count}")

    if invalid_count != EXPECTED_INVALID:
        print(f"\nWARNING: Expected {EXPECTED_INVALID} invalid paths, got {invalid_count}")

    if zero_byte_count != EXPECTED_ZERO_BYTE:
        print(f"\nWARNING: Expected {EXPECTED_ZERO_BYTE} zero-byte files, got {zero_byte_count}")

    # Step 4: Save manifest (no source_sha256 — computed in Phase C)
    print(f"\nSaving manifest to {MANIFEST_PATH}...")
    manifest_data = {
        "task": 67,
        "phase": "B_manifest_generation",
        "source_root": SOURCE_ROOT,
        "snapshot_path": SNAPSHOT_PATH,
        "total_snapshot_records": total_records,
        "null_path_count": null_count,
        "non_null_path_count": len(snapshot_paths),
        "unique_path_count": len(unique_paths),
        "matched_count": matched_count,
        "missing_count": missing_count,
        "invalid_count": invalid_count,
        "zero_byte_count": zero_byte_count,
        "sha256_deferred_to_phase_cd": True,
        "files": manifest,
    }

    with open(MANIFEST_PATH, 'w', encoding='utf-8') as f:
        json.dump(manifest_data, f, indent=2)

    total_size = sum(entry["file_size"] for entry in manifest)
    print(f"  Total manifest size (bytes): {total_size}")
    print(f"  Total manifest size (GB): {total_size / (1024**3):.4f}")
    print(f"Manifest saved successfully with {len(manifest)} entries.")


if __name__ == "__main__":
    main()
