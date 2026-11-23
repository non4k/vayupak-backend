---
name: task-10-9-12-completed
description: Task 10.9.12 PostgreSQL Schema Final Canonical Consistency Correction report completed
metadata:
  type: project
  originSessionId: 36501ecd-f1ef-41ac-adf9-e278b189af77
  modified: 2026-11-18T00:00:00.000Z
---

Task 10.9.12 PostgreSQL Schema Final Canonical Consistency Correction report written at Report/10.9.12-postgresql-schema-final-canonical-consistency-correction.txt.

8 issues addressed from Task 10.9.11:
A. Legacy ID Mapping Final Correction — tb_files.id → documents.legacy_id; documents.id = New Surrogate PK (not Legacy Source Field); documents.legacy_id = Target Column สำหรับ Legacy ID; ตรวจสอบทุก Section ให้สอดคล้องกัน
B. Canonical Index Inventory Final Correction — Index Name ไม่ซ้ำใน Inventory ทั้งหมด; idx_document_approvals/document_id คงรายการเดียวใน OPTIONAL SCHEMA พร้อม Condition One-to-many; uk_users_email นำออกจาก CORE SCHEMA และ Required Index ไปอยู่ใน PENDING SCHEMA DECISIONS
C. Department Relationship Evidence — แยก 5 ชั้นชัดเจน: Legacy Logical Relationship Evidence / Snapshot Observed Nullability / Target FK Proposal / Target Nullability Proposal / Target FK Schema Approval; department_id NULL = 7,655 records เป็น Snapshot เท่านั้น ไม่ใช่หลักฐานยืนยัน Relationship; ER Diagram ใช้ Simplified Entity Diagram ไม่แสดง Relationship
D. Snapshot JSON Value Type vs SQL Server Source Type — แยก 3 ชั้นสำหรับ 29 Fields; SQL Server Source Data Type = UNKNOWN ทุก Field (ไม่มี Table Definition); Snapshot JSON Value Type ใช้คำอธิบายตามหลักฐาน (JSON Number/String/Null, /Date(milliseconds)/) ห้ามใช้คำว่า VARCHAR-like/TEXT-like/INTEGER-like เสมือน SQL Server Data Type
E. Date Field Target Type Consistency — 5 Date Fields ทั้งหมด = UNDEDICED ทุก Section; SQL Server Source Data Type = UNKNOWN; Snapshot Serialization = /Date(milliseconds)/; Timezone = UNKNOWN; Conversion Rule = BLOCKED; ห้ามเหลือ TIMESTAMPTZ เป็น Proposed Type
F. Target ID Data Type Separation — documents.id = New Surrogate PK ไม่ได้รับค่าจาก Legacy tb_files.id โดยตรง; documents.legacy_id รับค่าจาก Legacy tb_files.id ไม่ใช่ Surrogate PK ไม่ใช้ SERIAL สำหรับ Legacy ID
G. Nullability Consistency — คงการแยก 3 ชั้น: Snapshot Observed Nullability / Legacy SQL Server Column Nullability / Target PostgreSQL Column Nullability; Legacy SQL Server Column Nullability = UNKNOWN ทุก Field; Snapshot Evidence: publish NULL=0, pin NULL=522, deleted_at NULL=16,247, token NULL=0, department_id NULL=7,655
H. Final Cross-Section Consistency Audit — ตรวจสอบ 26 รายการตั้งแต่ต้นจนจบ; ห้ามรายงาน CORRECTED หากยังมีข้อความผิดใน Section อื่น

Plus:
- Final Defect List — 19 defects (6 CORRECTED, 4 PENDING VERIFICATION, 2 PENDING BUSINESS DECISION, 1 PENDING BUSINESS APPROVAL, 1 PENDING SCHEMA APPROVAL, 1 UNKNOWN, 1 BLOCKED)
- Formal Approval Readiness Assessment — NOT READY FOR APPROVAL (10 checklist items, all "ไม่")
- Migration Sequence and Approval Gates — 20 steps; Task 10.9.12 stops before step 11 (schema creation)
- Strict Safety Confirmation — Read-only only; no DB creation, no SQL execution, no import, no Legacy connection, no .env access, no helper scripts, no temp files, no modifying old reports

Status: Complete, read-only design audit and report correction. Schema Design NOT READY FOR APPROVAL. Report is proposed design only, not yet approved by user. No database, schema, or code changes made.

RELATED: [[task-10-9-11-completed]], [[task-10-9-10-completed]], [[task-10-9-9-completed]], [[task-10-9-8-completed]], [[task-10-9-7-completed]], [[task-10-9-6-completed]], [[task-10-9-5-completed]], [[task-10-9-4-completed]], [[task-10-9-3-completed]], [[task-10-9-2-completed]], [[task-10-9-1-completed]]