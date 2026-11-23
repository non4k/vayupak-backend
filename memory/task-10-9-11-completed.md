---
name: task-10-9-11-completed
description: Task 10.9.11 PostgreSQL Schema Final Evidence and Mapping Correction report completed
metadata:
  type: project
  originSessionId: 36501ecd-f1ef-41ac-adf9-e278b189af77
  modified: 2026-11-18T00:00:00.000Z
---

Task 10.9.11 PostgreSQL Schema Final Evidence and Mapping Correction report written at Report/10.9.11-postgresql-schema-final-evidence-mapping-correction.txt.

7 issues addressed from Task 10.9.10:
A. Legacy ID Mapping Consistency — Section 7 Row 1 ระบุ Legacy tb_files.id → documents.id (Surrogate PK) ขัดแย้งกับ Section 3 ที่ระบุ Legacy tb_files.id → documents.legacy_id; แก้ไขให้สอดคล้องทุก Section; documents.id = Surrogate PK, documents.legacy_id = Target Column สำหรับ Legacy ID
B. Canonical Index Inventory — idx_document_approvals/document_id ยังปรากฏซ้ำใน OPTIONAL SCHEMA และ CONDITIONAL Index ใน 10.9.10; ต้องคงรายการเดียว; uk_users_email ไม่อยู่ใน CORE REQUIRED
C. ER Diagram Evidence Classification — departments o|--o{ documents อ้าง "ยืนยันแล้ว" จาก 7,655 NULL records แต่ NULL count ยืนยันแค่ข้อมูลที่เป็น NULL ไม่ได้ยืนยัน Target FK Relationship; เปลี่ยนเป็น Simplified Entity Diagram ไม่แสดง Relationship; แยกหลักฐานเป็น 4 ชั้น (Legacy Logical / Target FK Proposal / Target Nullability Proposal / Target FK Schema Approval)
D. Legacy 29 Source Data Types — Section 7 อ้าง SQL Server Data Type (INTEGER, TEXT, VARCHAR(255), TIMESTAMPTZ) โดยไม่มี Table Definition; เปลี่ยนเป็น UNKNOWN สำหรับทุก 29 Field; แยก 3 ชั้น (SQL Server Source Type / Snapshot Format / Target Type Proposal)
E. Nullability Evidence Separation — แยก 3 ชั้น: Snapshot Observed Nullability / Legacy SQL Server Column Nullability / Target PostgreSQL Column Nullability; หลักฐานเดิม: token NULL=0, publish NULL=0, deleted_at NULL=16,247, department_id NULL=7,655, pin NULL=522
F. Date Target Data Type Decision — date_file และ Date Fields อื่นเปลี่ยนจาก TIMESTAMPTZ เป็น UNDECIDED; Timezone = UNKNOWN; Date Conversion = BLOCKED
G. Final Cross-Section Consistency — ตรวจสอบ 26 รายการ; พบ Contradictions 6 รายการใน 10.9.10 ที่ต้องแก้

Plus:
- Final Defect List — 18 defects (1 CORRECTED, 11 PENDING VERIFICATION, 2 PENDING BUSINESS DECISION, 1 PENDING BUSINESS APPROVAL, 1 PENDING SCHEMA APPROVAL, 1 UNKNOWN, 1 BLOCKED)
- Formal Approval Readiness Assessment — NOT READY FOR APPROVAL
- Migration Sequence and Approval Gates — 20 steps; Task 10.9.11 stops before step 11 (schema creation)
- Strict Safety Confirmation — Read-only only; no DB creation, no SQL execution, no import, no Legacy connection, no .env access, no helper scripts, no temp files, no modifying old reports

Status: Complete, read-only design audit and report correction. Schema Design NOT READY FOR APPROVAL. Report is proposed design only, not yet approved by user. No database, schema, or code changes made.

RELATED: [[task-10-9-10-completed]], [[task-10-9-9-completed]], [[task-10-9-8-completed]], [[task-10-9-7-completed]], [[task-10-9-6-completed]], [[task-10-9-5-completed]], [[task-10-9-4-completed]], [[task-10-9-3-completed]], [[task-10-9-2-completed]], [[task-10-9-1-completed]]