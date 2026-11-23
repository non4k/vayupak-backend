#!/usr/bin/env python3
"""
Task 67 Phases C, D, E — Copy Matched Files to New Storage with SHA256 Verification

Phase C: Copy 16,074 unique matched files from Z:\db-vayupak\main\files
         to C:\dev\vayupak-storage\main\files\ with SHA256 verification.
Phase D: Re-verify SHA256 of every copied file against the manifest.
Phase E: Final verification — file count, total size, status PASS/PARTIAL/BLOCKED.

Safety rules:
- Source Z:\ is read-only: never write, delete, or rename anything on Z:\.
- Never overwrite an existing destination file.
- Verify SHA256 after every copy; any mismatch = problem.
- Copy each unique file once (4 snapshot paths are duplicates of the same file).
"""

import json
import hashlib
import os
import shutil
import sys
from pathlib import Path

MANIFEST_PATH = "C:/dev/vayupak-backend/copy_manifest_67.json"
COPY_REPORT_PATH = "C:/dev/vayupak-backend/copy_report_67.json"
VERIFY_REPORT_PATH = "C:/dev/vayupak-backend/verify_report_67.json"
FINAL_REPORT_PATH = "C:/dev/vayupak-backend/final_report_67.json"

SOURCE_READ_ONLY = True  # enforced: we only read from Z:


def sha256_file(filepath):
    """Compute SHA256 hash of a file."""
    h = hashlib.sha256()
    with open(filepath, 'rb') as f:
        while True:
            chunk = f.read(1024 * 1024)  # 1 MB chunks
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def load_manifest():
    if not os.path.isfile(MANIFEST_PATH):
        print(f"FATAL: Manifest not found: {MANIFEST_PATH}")
        print("Run Phase B (generate_manifest_67.py) first.")
        sys.exit(1)
    with open(MANIFEST_PATH, 'r', encoding='utf-8') as f:
        return json.load(f)


def phase_c_copy(manifest):
    """Copy each matched file to destination, verifying SHA256 after each copy."""
    files = manifest["files"]
    total = len(files)
    print(f"Phase C: Copying {total} files...")

    results = []
    copied = 0
    skipped_exists = 0
    copy_errors = 0
    hash_mismatches = 0
    problems = []

    dest_root = "C:/dev/vayupak-storage/main/files"
    os.makedirs(dest_root, exist_ok=True)

    for i, entry in enumerate(files):
        src = entry["source_full_path"]
        dst = entry["destination_full_path"]
        filename = entry["filename"]
        file_size = entry["file_size"]
        # source_sha256 is deferred to Phase C (not in manifest from fast Phase B)
        src_sha256 = entry.get("source_sha256")
        rel = entry["relative_path"]

        result = {
            "index": i,
            "relative_path": rel,
            "filename": filename,
            "file_size": file_size,
            "source_sha256": src_sha256,
            "status": None,
            "destination_sha256": None,
            "hash_match": None,
            "error": None,
        }

        # Safety: source must exist and be readable
        if not os.path.isfile(src):
            result["status"] = "ERROR"
            result["error"] = "Source file missing or not readable"
            copy_errors += 1
            problems.append(f"[{i}] {rel}: source missing")
            results.append(result)
            continue

        # Compute source SHA256 if not pre-computed in manifest
        if src_sha256 is None:
            try:
                src_sha256 = sha256_file(src)
                result["source_sha256"] = src_sha256
            except Exception as e:
                result["status"] = "ERROR"
                result["error"] = f"Source hash failed: {e}"
                copy_errors += 1
                problems.append(f"[{i}] {rel}: source hash failed: {e}")
                results.append(result)
                continue

        # Store computed source SHA256 back into manifest entry so Phase D can use it
        entry["source_sha256"] = src_sha256

        # Safety: never overwrite existing destination
        if os.path.exists(dst):
            # If it already exists with same size, treat as already-copied (skip)
            if os.path.isfile(dst) and os.path.getsize(dst) == file_size:
                result["status"] = "SKIPPED_EXISTS"
                skipped_exists += 1
                results.append(result)
                if (i + 1) % 1000 == 0:
                    print(f"  Processed {i + 1}/{total} (copied: {copied}, skipped: {skipped_exists})")
                continue
            else:
                result["status"] = "ERROR"
                result["error"] = "Destination exists with different size (refusing to overwrite)"
                copy_errors += 1
                problems.append(f"[{i}] {rel}: destination exists with different size")
                results.append(result)
                continue

        # Copy file (source read-only: shutil.copy2 only reads src, writes dst)
        try:
            shutil.copy2(src, dst)
        except Exception as e:
            result["status"] = "ERROR"
            result["error"] = f"Copy failed: {e}"
            copy_errors += 1
            problems.append(f"[{i}] {rel}: copy failed: {e}")
            # Clean up partial destination if any
            if os.path.exists(dst):
                try:
                    os.remove(dst)
                except OSError:
                    pass
            results.append(result)
            continue

        # Verify SHA256 of destination
        try:
            dst_sha256 = sha256_file(dst)
        except Exception as e:
            result["status"] = "ERROR"
            result["error"] = f"Destination hash failed: {e}"
            copy_errors += 1
            problems.append(f"[{i}] {rel}: destination hash failed: {e}")
            results.append(result)
            continue

        result["destination_sha256"] = dst_sha256
        match = (dst_sha256 == src_sha256)
        result["hash_match"] = match

        if match:
            result["status"] = "COPIED_VERIFIED"
            copied += 1
        else:
            result["status"] = "HASH_MISMATCH"
            hash_mismatches += 1
            problems.append(f"[{i}] {rel}: SHA256 mismatch (src={src_sha256[:12]}... dst={dst_sha256[:12]}...)")

        if (i + 1) % 1000 == 0:
            print(f"  Processed {i + 1}/{total} (copied: {copied}, skipped: {skipped_exists}, errors: {copy_errors}, mismatches: {hash_mismatches})")

    results.sort(key=lambda r: r["index"])

    report = {
        "task": 67,
        "phase": "C_copy_with_sha256_verification",
        "manifest_path": MANIFEST_PATH,
        "destination_root": dest_root,
        "source_read_only": SOURCE_READ_ONLY,
        "total_in_manifest": total,
        "copied_verified": copied,
        "skipped_already_exists": skipped_exists,
        "copy_errors": copy_errors,
        "hash_mismatches": hash_mismatches,
        "total_problems": copy_errors + hash_mismatches,
        "problems": problems,
        "results": results,
    }

    with open(COPY_REPORT_PATH, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2)

    print(f"\nPhase C complete.")
    print(f"  Copied+verified: {copied}")
    print(f"  Skipped (already exists): {skipped_exists}")
    print(f"  Copy errors: {copy_errors}")
    print(f"  Hash mismatches: {hash_mismatches}")
    print(f"  Total problems: {copy_errors + hash_mismatches}")
    print(f"  Report: {COPY_REPORT_PATH}")
    return report


def phase_d_verify(manifest):
    """Re-verify SHA256 of every file in the destination against the manifest."""
    files = manifest["files"]
    total = len(files)
    print(f"\nPhase D: Re-verifying SHA256 of {total} destination files...")

    results = []
    verified = 0
    missing = 0
    mismatches = 0
    hash_errors = 0
    problems = []

    for i, entry in enumerate(files):
        dst = entry["destination_full_path"]
        filename = entry["filename"]
        file_size = entry["file_size"]
        src_sha256 = entry["source_sha256"]
        rel = entry["relative_path"]

        result = {
            "index": i,
            "relative_path": rel,
            "filename": filename,
            "file_size": file_size,
            "expected_sha256": src_sha256,
            "status": None,
            "actual_sha256": None,
            "size_match": None,
            "hash_match": None,
            "error": None,
        }

        if not os.path.isfile(dst):
            result["status"] = "MISSING"
            result["error"] = "Destination file missing"
            missing += 1
            problems.append(f"[{i}] {rel}: destination missing")
            results.append(result)
            continue

        actual_size = os.path.getsize(dst)
        size_match = (actual_size == file_size)
        result["size_match"] = size_match

        if not size_match:
            result["status"] = "SIZE_MISMATCH"
            mismatches += 1
            problems.append(f"[{i}] {rel}: size mismatch (expected {file_size}, got {actual_size})")
            results.append(result)
            continue

        try:
            actual_sha256 = sha256_file(dst)
        except Exception as e:
            result["status"] = "ERROR"
            result["error"] = f"Hash failed: {e}"
            hash_errors += 1
            problems.append(f"[{i}] {rel}: hash failed: {e}")
            results.append(result)
            continue

        result["actual_sha256"] = actual_sha256
        match = (actual_sha256 == src_sha256)
        result["hash_match"] = match

        if match:
            result["status"] = "VERIFIED"
            verified += 1
        else:
            result["status"] = "HASH_MISMATCH"
            mismatches += 1
            problems.append(f"[{i}] {rel}: SHA256 mismatch")

        if (i + 1) % 2000 == 0:
            print(f"  Verified {i + 1}/{total} (ok: {verified}, problems: {missing + mismatches + hash_errors})")

    report = {
        "task": 67,
        "phase": "D_sha256_reverification",
        "manifest_path": MANIFEST_PATH,
        "total_in_manifest": total,
        "verified": verified,
        "missing": missing,
        "mismatches": mismatches,
        "hash_errors": hash_errors,
        "total_problems": missing + mismatches + hash_errors,
        "problems": problems,
        "results": results,
    }

    with open(VERIFY_REPORT_PATH, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2)

    print(f"\nPhase D complete.")
    print(f"  Verified: {verified}")
    print(f"  Missing: {missing}")
    print(f"  Mismatches: {mismatches}")
    print(f"  Hash errors: {hash_errors}")
    print(f"  Total problems: {missing + mismatches + hash_errors}")
    print(f"  Report: {VERIFY_REPORT_PATH}")
    return report


def phase_e_final(manifest, copy_report, verify_report):
    """Final verification: count files, total size, determine PASS/PARTIAL/BLOCKED."""
    files = manifest["files"]
    total_expected = len(files)
    dest_root = "C:/dev/vayupak-storage/main/files"

    # Count actual files in destination
    actual_files = []
    actual_total_size = 0
    if os.path.isdir(dest_root):
        for name in os.listdir(dest_root):
            fpath = os.path.join(dest_root, name)
            if os.path.isfile(fpath):
                actual_files.append(name)
                actual_total_size += os.path.getsize(fpath)

    actual_count = len(actual_files)

    # Determine status
    copy_problems = copy_report["total_problems"]
    verify_problems = verify_report["total_problems"]
    copied = copy_report["copied_verified"]
    skipped = copy_report["skipped_already_exists"]
    verified = verify_report["verified"]

    total_success = copied + skipped  # files present and valid in destination
    all_hashes_match = (verify_problems == 0)
    count_matches = (actual_count == total_expected)

    if copy_problems == 0 and verify_problems == 0 and count_matches and total_success == total_expected:
        status = "PASS"
    elif verified >= total_expected * 0.99 and all_hashes_match:
        status = "PARTIAL"
    else:
        status = "BLOCKED"

    report = {
        "task": 67,
        "phase": "E_final_verification",
        "manifest_path": MANIFEST_PATH,
        "destination_root": dest_root,
        "source_root": manifest["source_root"],
        "snapshot_path": manifest["snapshot_path"],
        "status": status,
        "total_expected": total_expected,
        "actual_file_count": actual_count,
        "actual_total_size_bytes": actual_total_size,
        "actual_total_size_gb": actual_total_size / (1024 ** 3),
        "copied_verified": copied,
        "skipped_already_exists": skipped,
        "verified_ok": verified,
        "copy_problems": copy_problems,
        "verify_problems": verify_problems,
        "count_matches": count_matches,
        "all_hashes_match": all_hashes_match,
        "manifest_matched_count": manifest["matched_count"],
        "manifest_missing_count": manifest["missing_count"],
        "manifest_invalid_count": manifest["invalid_count"],
        "manifest_zero_byte_count": manifest["zero_byte_count"],
        "copy_report": COPY_REPORT_PATH,
        "verify_report": VERIFY_REPORT_PATH,
        "final_report": FINAL_REPORT_PATH,
    }

    with open(FINAL_REPORT_PATH, 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=2)

    print(f"\n=== Phase E: Final Verification ===")
    print(f"  Status: {status}")
    print(f"  Expected files: {total_expected}")
    print(f"  Actual files in destination: {actual_count}")
    print(f"  Destination total size: {actual_total_size:,} bytes ({actual_total_size / (1024**3):.4f} GB)")
    print(f"  Copied+verified: {copied}")
    print(f"  Skipped (already existed): {skipped}")
    print(f"  Verify OK: {verified}")
    print(f"  Copy problems: {copy_problems}")
    print(f"  Verify problems: {verify_problems}")
    print(f"  Count matches: {count_matches}")
    print(f"  All hashes match: {all_hashes_match}")
    print(f"  Report: {FINAL_REPORT_PATH}")
    return report


def main():
    manifest = load_manifest()
    print(f"Manifest loaded: {manifest['matched_count']} matched files from {manifest['source_root']}")
    print(f"Snapshot: {manifest['snapshot_path']}")
    print(f"Source read-only enforced: {SOURCE_READ_ONLY}")

    copy_report = phase_c_copy(manifest)
    verify_report = phase_d_verify(manifest)
    final_report = phase_e_final(manifest, copy_report, verify_report)

    print(f"\n=== TASK 67 FINAL STATUS: {final_report['status']} ===")
    return final_report


if __name__ == "__main__":
    main()
