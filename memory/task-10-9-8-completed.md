---
name: task-10-9-8-completed
description: Task 10.9.8 PostgreSQL Schema Design Final Consistency Correction report completed
metadata:
  type: project
  originSessionId: 36501ecd-f1ef-41ac-adf9-e278b189af77
modified: 2026-11-18T06:50:00.000Z
---

Task 10.9.8 PostgreSQL Schema Design Final Consistency Correction report written at Report/10.9.8-postgresql-schema-final-consistency-correction.txt.

Issues A-H addressed from Task 10.9.7:
A. FK Nullability and ER Diagram Correction — documents.department_id = NULL (7,655 records, CORRECTED); other FKs PENDING VERIFICATION; ER Diagram departments o|--o{ documents; Unresolved Nullability List (4 items)
B. Full Index Inventory Deduplication — Single Source Index Inventory (CORE/OPTIONAL/FUTURE); removed duplicate idx_document_approvals/document_id; uk_users_email marked PENDING SCHEMA APPROVAL; no Explicit Index duplicate of PK/UNIQUE
C. users.email UNIQUE Constraint — No evidence email must be unique; all 7 questions UNKNOWN; moved to PENDING SCHEMA APPROVAL; not CORE REQUIRED INDEX
D. Legacy ID Mapping Validation — 10 Validation Rules (Rule 1 and 2 separated, not duplicate); Mapping Strategy A (Master Table legacy_id) vs B (Separate Mapping Table); PENDING BUSINESS DECISION
E. download_count Final Rules — INTEGER NULL DEFAULT 0; Legacy Import sends NULL explicitly; Application Insert = 0; Atomic Increment with COALESCE; Frontend Presentation separates NULL (unknown) from 0 (zero)
F. Master Data Preservation — 57 Categories, 54 Departments (incl. id=48) must be preserved; "Document ID 48" corrected to "Department ID 48"; PENDING BUSINESS DECISION
G. Optional/Future Table Scope — CORE = 4 tables, OPTIONAL = document_approvals, FUTURE = audit_logs, document_attachments NOT IN SCOPE; ON DELETE all 9 FKs PENDING BUSINESS APPROVAL
H. Legacy Column Duplication Audit — legacy_category_id / legacy_department_id UNKNOWN vs Table Definition เดิม; PENDING VERIFICATION; Full Legacy 29-Field Preservation Matrix

Plus Date Conversion Safety (BLOCKED, Timezone UNKNOWN), Cross-Section Consistency Matrix (25 checks), Migration Sequence (21 steps, steps 12+ blocked), Remaining Unknown/Pending Decisions (19 items), Risk Assessment (8 risks), Recommendation and Next Steps (18 steps), Strict Safety Confirmation

21 sections completed: Executive Summary, Evidence Reviewed, Issue A-H audits, Date Conversion Status, Cross-Section Consistency Matrix, Corrected Core Schema Proposal, Full Legacy 29-Field Preservation Matrix, Migration Sequence, Remaining Unknown/Pending Decisions, Risk Assessment, Recommendation and Next Steps, Strict Safety Confirmation

Status: Complete, read-only design consistency correction. Schema Design NOT yet consistent enough for actual PostgreSQL Schema creation. Report is proposed design only, not yet approved by user. No database, schema, or code changes made.

RELATED: [[task-10-9-7-completed]], [[task-10-9-6-completed]], [[task-10-9-5-completed]], [[task-10-9-4-completed]], [[task-10-9-3-completed]], [[task-10-9-2-completed]], [[task-10-9-1-completed]]
