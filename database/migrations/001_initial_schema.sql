-- ============================================================================
-- VAYUPAK BACKEND — TASK 11.0: PostgreSQL Schema Migration (Development Only)
-- Date: 2026-11-18
-- Status: Migration file created, NOT executed
-- ============================================================================
-- สร้างไฟล์マイเกรชชันสำหรับระบบจัดการเอกสารดาวน์โหลด
-- รองรับข้อมูล Legacy ทั้ง 29 Fields ของ tb_files
-- แยก Legacy ID (documents.legacy_id) ออกจาก Primary Key ใหม่ (documents.id)
-- ห้าม Execute SQL ไฟล์นี้ในฐานข้อมูลจริง
-- ============================================================================

-- ------------------------------------------------------------
-- 1. ตารางหน่วยงาน (Departments)
-- รองรับ Legacy department_id จาก tb_files (nullable)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS departments (
    id SERIAL PRIMARY KEY,
    legacy_id INTEGER UNIQUE,
    name VARCHAR(255) NOT NULL,
    publish BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE,
    created_by INTEGER,
    updated_by INTEGER
);

-- ------------------------------------------------------------
-- 2. ตารางหมวดหมู่เอกสาร (Categories)
-- รองรับ Legacy category_id จาก tb_files
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    legacy_id INTEGER UNIQUE,
    name VARCHAR(150) NOT NULL,
    title_en VARCHAR(150),
    text TEXT,
    text_en TEXT,
    alias VARCHAR(255),
    publish BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE,
    created_by INTEGER,
    updated_by INTEGER
);

-- ------------------------------------------------------------
-- 3. ตารางผู้ใช้งานระบบ (Users)
-- รองรับข้อมูลที่ยังไม่มีความสัมพันธ์กับเอกสาร
-- ไม่สร้าง FK จากสมมติฐานที่ยังไม่ได้รับการยืนยัน
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(50) PRIMARY KEY,
    username VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    position VARCHAR(255),
    department VARCHAR(255),
    email VARCHAR(255),
    phone VARCHAR(100),
    role VARCHAR(50) NOT NULL DEFAULT 'viewer',
    status VARCHAR(50) DEFAULT 'active',
    permissions JSONB DEFAULT '[]'::jsonb,
    last_login TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- 4. ตารางเอกสาร / หนังสือเวียน (Documents)
-- documents.id = New Surrogate Primary Key
-- documents.legacy_id = Target Column สำหรับ Legacy tb_files.id
-- รองรับ NULL โดยไม่สร้างค่าแทนขึ้นเอง
-- เก็บ Legacy fields ที่ยังไม่ทราบความหมายไว้โดยไม่ตีความผิด
-- Mapping ตาราง Legacy 29 Fields → documents columns:
--   id              → legacy_id
--   number_file     → number_file (ค่าเดิมเก็บไว้โดยตรง)
--   filename        → filename (ค่าเดิมเก็บไว้โดยตรง)
--   text            → text (ค่าเดิมเก็บไว้โดยตรง)
--   text_en         → text_en (ค่าเดิมเก็บไว้โดยตรง)
--   publish_start   → publish_start (ค่าเดิมเก็บไว้โดยตรง)
--   created_by      → created_by (ค่าเดิมเก็บไว้โดยตรง)
--   updated_by      → updated_by (ค่าเดิมเก็บไว้โดยตรง)
--   อื่น ๆ           → ตามคอลัมน์ที่แสดงด้านล่าง
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
    id SERIAL PRIMARY KEY,
    legacy_id INTEGER UNIQUE,
    -- Legacy fields (เก็บค่าเดิมจาก tb_files โดยไม่เปลี่ยนชื่อ)
    number_file VARCHAR(100),            -- number_file (เลขที่หนังสือจาก Legacy)
    filename VARCHAR(500),               -- filename (ชื่อไฟล์จาก Legacy)
    text TEXT,                           -- text (เนื้อหาจาก Legacy)
    text_en TEXT,                        -- text_en (เนื้อหาภาษาอังกฤษจาก Legacy)
    publish_start TIMESTAMP WITH TIME ZONE, -- publish_start (วันที่เริ่มเผยแพร่จาก Legacy)
    created_by INTEGER,                  -- created_by (ผู้สร้างจาก Legacy)
    updated_by INTEGER,                  -- updated_by (ผู้แก้ไขล่าสุดจาก Legacy)
    publish BOOLEAN,                     -- publish (สถานะการเผยแพร่จาก Legacy)
    lang VARCHAR(10),                    -- lang (ภาษาจาก Legacy)
    type VARCHAR(20),                    -- type (ประเภทเอกสารจาก Legacy)
    date_file DATE,                      -- date_file (วันที่ในเอกสารจาก Legacy)
    pin BOOLEAN,                         -- pin (หมุดจาก Legacy)
    file_path TEXT,                      -- path (เส้นทางไฟล์จาก Legacy)
    legacy_category_id INTEGER,          -- legacy_category_id (Legacy category_id ก่อนแปลงเป็น Surrogate)
    legacy_department_id INTEGER,        -- legacy_department_id (Legacy department_id ก่อนแปลงเป็น Surrogate)
    -- Mapped / New fields (ชื่อต่างจาก Legacy หรือเป็น field ใหม่ของระบบ)
    doc_no VARCHAR(100),                 -- mapped from number_file (แสดงในรูปแบบใหม่)
    title TEXT,                          -- mapped from filename (ใช้เป็นชื่อแสดงผล)
    description TEXT,                    -- mapped from text (รายละเอียดสรุปย่อ)
    note TEXT,                           -- note
    category_id INTEGER REFERENCES categories(id),                 -- category_id (Surrogate FK → categories.id)
    department_id INTEGER REFERENCES departments(id),              -- department_id (nullable, Surrogate FK → departments.id)
    urgency VARCHAR(50) DEFAULT 'ปกติ',
    doc_type VARCHAR(20) DEFAULT 'file', -- mapped from type (แสดงในรูปแบบใหม่)
    display_scope VARCHAR(50) DEFAULT 'both',
    link_url TEXT,                       -- link_url (สำหรับประเภทลิงก์ของระบบใหม่, ไม่ได้ map จาก path)
    period VARCHAR(255),                 -- ช่วงเวลากิจกรรม (รูปแบบภาษาไทย)
    period_start DATE,                   -- วันที่เริ่มต้นกิจกรรม (field ใหม่ของระบบ)
    period_end DATE,                     -- วันที่สิ้นสุดกิจกรรม (field ใหม่ของระบบ)
    period_mode VARCHAR(20) DEFAULT 'none',
    language VARCHAR(10) DEFAULT 'TH',   -- mapped from lang (แสดงในรูปแบบใหม่)
    date_th VARCHAR(100),                -- วันที่หนังสือรูปแบบไทย (field ใหม่ของระบบ)
    doc_date DATE,                       -- mapped from date_file (แสดงในรูปแบบใหม่)
    filename_en VARCHAR(500),            -- filename_en
    old_filename VARCHAR(255),           -- old_filename
    ext VARCHAR(50),                     -- ext
    size INTEGER,                        -- size
    token VARCHAR(255) UNIQUE,           -- token
    hit INTEGER DEFAULT 0,               -- hit (views)
    downloads INTEGER DEFAULT 0,     -- downloads (จำนวนครั้งที่ดาวน์โหลด)
    site_id INTEGER DEFAULT 0,           -- site_id
    is_published BOOLEAN DEFAULT FALSE,  -- publish
    is_pinned BOOLEAN,                   -- pin (nullable)
    source TEXT,                         -- source
    number_new VARCHAR(50),              -- number_new
    created_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE,
    deleted_at TIMESTAMP WITH TIME ZONE, -- soft delete
    deleted_by INTEGER
);

-- ------------------------------------------------------------
-- 5. ตารางบันทึกประวัติการตรวจสอบ (Audit Logs) — Future Schema
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(50) REFERENCES users(id),
    user_name VARCHAR(255),
    action VARCHAR(255) NOT NULL,
    target VARCHAR(255),
    ip_address VARCHAR(50),
    status VARCHAR(50) DEFAULT 'success',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ------------------------------------------------------------
-- Indexes (ตาราง documents มี Index สำหรับ FK ทั้งสองคอลัมน์แล้ว)
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_documents_legacy_id ON documents(legacy_id);
CREATE INDEX IF NOT EXISTS idx_documents_legacy_category_id ON documents(legacy_category_id);
CREATE INDEX IF NOT EXISTS idx_documents_legacy_department_id ON documents(legacy_department_id);
CREATE INDEX IF NOT EXISTS idx_documents_category_id ON documents(category_id);
CREATE INDEX IF NOT EXISTS idx_documents_department_id ON documents(department_id);
CREATE INDEX IF NOT EXISTS idx_documents_is_published ON documents(is_published) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_documents_created_at ON documents(created_at);
CREATE INDEX IF NOT EXISTS idx_documents_doc_type ON documents(doc_type);
CREATE INDEX IF NOT EXISTS idx_documents_token ON documents(token);
CREATE INDEX IF NOT EXISTS idx_categories_legacy_id ON categories(legacy_id);
CREATE INDEX IF NOT EXISTS idx_departments_legacy_id ON departments(legacy_id);

-- ------------------------------------------------------------
-- หมายเหตุสำคัญ (IMPORTANT NOTES)
-- ------------------------------------------------------------
-- 1. ไฟล์นี้เป็นเฉพาะไฟล์マイเกรชชัน ห้าม Execute SQL
-- 2. documents.id = Surrogate PK (SERIAL), documents.legacy_id = Legacy ID (INTEGER UNIQUE)
-- 3. Foreign Key Constraints ที่สร้างแล้ว
--    - documents.category_id → categories(id)
--    - documents.department_id → departments(id)
-- 4. ค่า NULL ถูกเก็บไว้ตามจริง ไม่สร้างค่าแทนขึ้นเอง
-- 5. Legacy fields ทั้ง 29 Field ถูกเก็บไว้ครบถ้วน โดยไม่รวมหรือเปลี่ยนความหมาย:
--    - Legacy field เดิมถูกเก็บไว้ในคอลัมน์ที่มีชื่อเดียวกัน (เช่น text, text_en, publish_start, number_file)
--    - Field ที่มีการ Mapping ให้ระบุ Mapping ชัดเจนในคอมเมนต์ด้านบนแต่ละคอลัมน์
-- 6. Legacy ID ↔ Surrogate ID Conversion:
--    - documents.category_id เก็บ categories.id (Surrogate PK) ไม่ใช่ categories.legacy_id
--    - documents.department_id เก็บ departments.id (Surrogate PK) ไม่ใช่ departments.legacy_id
--    - documents.legacy_category_id เก็บ Legacy category_id (ก่อนแปลงเป็น Surrogate)
--    - documents.legacy_department_id เก็บ Legacy department_id (ก่อนแปลงเป็น Surrogate)
--    - การแปลง Legacy ID → Surrogate ID ต้องทำผ่านการ JOIN กับ categories/departments โดยใช้ legacy_id
--    - ห้ามนำ Legacy ID ไปเก็บใน Surrogate ID column โดยตรง
--    - Foreign Key Constraint บังคับแล้วสำหรับ documents.category_id → categories(id) และ documents.department_id → departments(id)
-- 7. Date fields ใช้รูปแบบ TIMESTAMP WITH TIME ZONE (จาก /Date(ms)/ serialization)
-- 8. ไม่มีการสร้าง Database หรือ Schema จริงจากไฟล์นี้
-- ============================================================================