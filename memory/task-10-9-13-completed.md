---
name: task-10-9-13-completed
description: Task 10.9.13 PostgreSQL Schema Final Residual Contradiction Correction report completed
metadata:
  type: project
  originSessionId: 36501ecd-f1ef-41ac-adf9-e278b189af77
  modified: 2026-11-18T00:00:00.000Z
---

Task 10.9.13 PostgreSQL Schema Final Residual Contradiction Correction report written at Report/10.9.13-postgresql-schema-final-residual-contradiction-correction.txt.

8 issues addressed from Task 10.9.12:
A. Legacy ID Mapping — เพิ่มคอลัมน์ Target Mapping ใน 29 Fields Matrix; Field id แสดง documents.legacy_id เท่านั้น (ไม่ใช่ documents.id); แยก Target Surrogate ID ออกจาก Legacy Field Matrix
B. Canonical Index Inventory — ลบแถว idx_document_approvals/document_id ซ้ำออกจาก CONDITIONAL Index Table; ใช้ข้อความอ้างอิงแทน; uk_users_email อยู่ใน PENDING SCHEMA DECISIONS เท่านั้น
C. Department Relationship Evidence — แยก 5 ชั้นชัดเจน: Legacy Logical (department_lookup.txt เท่านั้น) / Snapshot Nullability (NULL count เท่านั้น) / Target FK Proposal / Target Nullability Proposal / Target FK Schema Approval; ห้ามปะปนหลักฐาน
D. Snapshot JSON Value Type Evidence — เปลี่ยน Snapshot JSON Value Type เป็น UNKNOWN สำหรับ Field ที่ไม่มีหลักฐานเฉพาะ; มีหลักฐาน /Date(ms)/ สำหรับ Date Fields เท่านั้น
E. Date Field Consistency — เปลี่ยน Conversion Rule จาก PENDING RULE APPROVAL เป็น BLOCKED ทั้ง 5 Date Fields; ทั้งหมด = UNDECIDED
F. Nullability and Target Approval — เปลี่ยน Defect #13 จาก CORRECTED เป็น PROPOSED / PENDING SCHEMA APPROVAL; แยก 3 ชั้น Nullability ชัดเจน
G. Final Cross-Section Audit — ตรวจสอบ 31 รายการ; แก้ไขความขัดแย้งจาก Issues A-F
H. Final Defect Register — สร้างใหม่ 20 รายการ (8 แก้ไขแล้วในรายงานนี้, 12 ยังเหลือจากแหล่งภายนอก)

Plus:
- Formal Approval Readiness — NOT READY FOR APPROVAL (ทุกด้าน = ไม่)
- Migration and Approval Gates — ยืนยันว่าไม่สร้าง Schema, ไม่ Execute SQL, ไม่ Import ข้อมูล
- Strict Safety Confirmation — Read-only only; ไม่แก้ไขรายงานเก่า; ไม่สร้างไฟล์ชั่วคราว

Status: Complete, read-only report correction. Schema Design NOT READY FOR APPROVAL. Report is proposed design only, not yet approved by user. No database, schema, or code changes made. No old reports modified.

RELATED: [[task-10-9-12-completed]], [[task-10-9-11-completed]], [[task-10-9-10-completed]], [[task-10-9-9-completed]], [[task-10-9-8-completed]], [[task-10-9-7-completed]], [[task-10-9-6-completed]], [[task-10-9-5-completed]], [[task-10-9-4-completed]], [[task-10-9-3-completed]], [[task-10-9-2-completed]], [[task-10-9-1-completed]]