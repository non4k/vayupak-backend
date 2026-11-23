---
name: task-12-0-d-completed
description: Task 12.0-D Verify Parameterized Query Correctness in Document Model completed
metadata:
  type: project
---

Task 12.0-D Verify Parameterized Query Correctness in Document Model — COMPLETED

All 4 methods in src/models/document.model.js (findAll, findById, incrementViews, incrementDownloads) use PostgreSQL $N placeholders with separate parameters arrays passed to pool.query(). No string concatenation with user input anywhere. The sort parameter is whitelist-checked; page/limit use parseInt.

Added test/integration/parameterized-query.test.js with 3 test cases that spy on pool.query to verify SQL and parameters are sent separately, test SQL injection attempt inputs don't alter SQL structure, and confirm malicious input is in the parameters array not the SQL string.

Updated package.json scripts: added test:pq command and included parameterized-query.test.js in npm test.

Static validation: node --check PASS on test file, JSON.parse PASS on package.json.

Report: Report/Task-12.0-D-Parameterized-Query-Verification.txt (written in Thai per user request).

**Why:** Task 12.0-D required confirming documentModel uses parameterized queries and improving test coverage beyond the insufficient existing test (which only checked findAll is a function and expected missing-table error).

**How to apply:** The new test file can be run with `npm run test:pq` without database connection (uses pool.query spy). For real database testing, PGPASSWORD must be set from Windows Credential Manager and migration must be executed first.
