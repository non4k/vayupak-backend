'use strict';

const path = require("path");
const fs = require("fs");
const os = require("os");
const net = require("net");
const { execFile } = require("child_process");
const mammoth = require("mammoth");
const pdfParseLib = require("pdf-parse");
const { createWorker } = require("tesseract.js");

const PADDLE_PYTHON_EXE = process.env.PADDLE_PYTHON_EXE || "C:\\vayupak-ocr\\venv\\Scripts\\python.exe";
const PADDLE_OCR_SCRIPT = path.resolve(__dirname, "../../scripts/paddle_ocr.py");

const THAI_PUA_MAP = {
    "\uF700": "\u0E10", "\uF701": "\u0E34", "\uF702": "\u0E35", "\uF703": "\u0E36",
    "\uF704": "\u0E37", "\uF705": "\u0E48", "\uF706": "\u0E49", "\uF707": "\u0E4A",
    "\uF708": "\u0E4B", "\uF709": "\u0E4C", "\uF70A": "\u0E48", "\uF70B": "\u0E49",
    "\uF70C": "\u0E4A", "\uF70D": "\u0E4B", "\uF70E": "\u0E4C", "\uF70F": "\u0E0D",
    "\uF710": "\u0E31", "\uF711": "\u0E4D", "\uF712": "\u0E47", "\uF713": "\u0E48",
    "\uF714": "\u0E49", "\uF715": "\u0E4A", "\uF716": "\u0E4B", "\uF717": "\u0E4C",
    "\uF718": "\u0E38", "\uF719": "\u0E39", "\uF71A": "\u0E3A"
};

const THAI_DIGITS_MAP = {
    "๐": "0", "๑": "1", "๒": "2", "๓": "3", "๔": "4",
    "๕": "5", "๖": "6", "๗": "7", "๘": "8", "๙": "9"
};

const THAI_MONTH_INDEX = {
    "มกราคม": 1, "ม.ค.": 1, "ม.ค": 1,
    "กุมภาพันธ์": 2, "ก.พ.": 2, "ก.พ": 2,
    "มีนาคม": 3, "มี.ค.": 3, "มี.ค": 3,
    "เมษายน": 4, "เม.ย.": 4, "เม.ย": 4,
    "พฤษภาคม": 5, "พ.ค.": 5, "พ.ค": 5,
    "มิถุนายน": 6, "มิ.ย.": 6, "มิ.ย": 6,
    "กรกฎาคม": 7, "ก.ค.": 7, "ก.ค": 7,
    "สิงหาคม": 8, "ส.ค.": 8, "ส.ค": 8,
    "กันยายน": 9, "ก.ย.": 9, "ก.ย": 9,
    "ตุลาคม": 10, "ต.ค.": 10, "ต.ค": 10,
    "พฤศจิกายน": 11, "พ.ย.": 11, "พ.ย": 11,
    "ธันวาคม": 12, "ธ.ค.": 12, "ธ.ค": 12
};

const THAI_SHORT_MONTHS = [
    "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.",
    "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."
];

function thaiDigitsToAscii(str = "") {
    return String(str).replace(/[๐-๙]/g, ch => THAI_DIGITS_MAP[ch] || ch);
}

const THAI_COMMON_TYPO_FIXES = [
    [/\bดวนที่สุด\b/g, "ด่วนที่สุด"],
    [/\bดวนมาก\b/g, "ด่วนมาก"],
    [/\bสานักงาน/g, "สำนักงาน"],
    [/\bสานัก/g, "สำนัก"],
    [/\bจานวน/g, "จำนวน"],
    [/\bกาหนด/g, "กำหนด"],
    [/\bดาเนินการ/g, "ดำเนินการ"],
    [/\bคาสั่ง/g, "คำสั่ง"],
    [/\bอานาจ/g, "อำนาจ"],
    [/\bสาเนา/g, "สำเนา"],
    [/\bสาคัญ/g, "สำคัญ"],
    [/\bประจา/g, "ประจำ"],
    [/\bตาแหน่ง/g, "ตำแหน่ง"],
    [/\bข้าราชการพลเรือนสามัญ/g, "ข้าราชการพลเรือนสามัญ"],
    [/มาตรา\s*๕ซ/g, "มาตรา ๕๗"],
    [/เลือนเงินเดือน/g, "เลื่อนเงินเดือน"],
    [/เลือนตำแหน่ง/g, "เลื่อนตำแหน่ง"],
    [/สังเลือน/g, "สั่งเลื่อน"],
    [/\(ลงชือ\)/g, "(ลงชื่อ)"],
    [/สำเนาถูกตอง/g, "สำเนาถูกต้อง"],
    [/\bวันที\s+/g, "วันที่ "],
    [/\bสัง\s*ณ\s*วันที/g, "สั่ง ณ วันที่"],
    [/\b(?:we|WA|ne)\.\s*(?=[๒2][๕5])/gi, "พ.ศ. "],
    [/ตำแ\s+น่ง/g, "ตำแหน่ง"],
    [/ปลดกระทรวง/g, "ปลัดกระทรวง"],
    [/กระทรวงการคลง/g, "กระทรวงการคลัง"],
    [/ราชการพลเรือน/g, "ราชการพลเรือน"],
    [/เพิมเติม/g, "เพิ่มเติม"],
    [/ปฏิบติราชการ/g, "ปฏิบัติราชการ"],
    [/จึงเรียนมาเพือ/g, "จึงเรียนมาเพื่อ"],
    [/เพือโปรด/g, "เพื่อโปรด"],
    [/งบประมาน/g, "งบประมาณ"],
    [/รายละเอยด/g, "รายละเอียด"],
    [/ประกาส/g, "ประกาศ"],
    [/สังการ/g, "สั่งการ"],
    [/คณะกรรมกาน/g, "คณะกรรมการ"],
    [/ผู้อานวยการ/g, "ผู้อำนวยการ"],
    [/อธิบดึ/g, "อธิบดี"]
];

/**
 * ปรับมาตรฐานอักขระไทย แก้ PUA glyph, รวมสระอำที่แตกด้วยช่องว่าง และแก้คำสะกดผิดพบบ่อยจาก OCR/PDF
 */
function normalizeThaiText(input = "") {
    let s = String(input)
        .replace(/\u0000/g, "")
        .replace(/[\uF700-\uF71A]/g, ch => THAI_PUA_MAP[ch] || ch)
        .replace(/\u0E4D([\u0E48-\u0E4B]?)\u0E32/g, "\u0E33$1")
        // รวมสระอำที่ฟอนต์ PDF แยกเป็น "พยัญชนะ + ช่องว่าง + า" เช่น ด าเนินการ -> ดำเนินการ, จัดท า -> จัดทำ
        .replace(/([ก-ฮ][\u0E48-\u0E4B]?)[ \t]+\u0E32(?=[ก-ฮ\u0E30-\u0E4E])/g, "$1\u0E33")
        .replace(/([^\s][ก-ฮ][\u0E48-\u0E4B]?)[ \t]+\u0E32(?=\s|$)/g, "$1\u0E33")
        // รวมสระบน-ล่าง/วรรณยุกต์ที่หลุดช่องว่างจาก PDF/OCR
        .replace(/([ก-ฮ])[ \t]+([\u0E31\u0E34-\u0E3A\u0E47-\u0E4E])/g, "$1$2");

    for (const [pat, rep] of THAI_COMMON_TYPO_FIXES) {
        s = s.replace(pat, rep);
    }
    return s;
}

const TESSDATA_CACHE = path.resolve(__dirname, "../../tessdata_cache");
let ocrWorkerPromise = null;

async function getOcrWorker() {
    if (!ocrWorkerPromise) {
        fs.mkdirSync(TESSDATA_CACHE, { recursive: true });
        ocrWorkerPromise = (async () => {
            const worker = await createWorker("tha+eng", 1, { cachePath: TESSDATA_CACHE });
            if (typeof worker.setParameters === "function") {
                await worker.setParameters({
                    tessedit_pageseg_mode: "3",
                    preserve_interword_spaces: "1"
                }).catch(() => {});
            }
            return worker;
        })().catch(err => {
            ocrWorkerPromise = null;
            throw err;
        });
    }
    return ocrWorkerPromise;
}

async function closeOcrWorker() {
    if (ocrWorkerPromise) {
        try {
            const w = await ocrWorkerPromise;
            if (w && typeof w.terminate === "function") {
                await w.terminate();
            }
        } catch (_) {}
        ocrWorkerPromise = null;
    }
}

async function runPaddleOcrOnBuffer(buffer, maxPages = 2) {
    if (!fs.existsSync(PADDLE_PYTHON_EXE) || !fs.existsSync(PADDLE_OCR_SCRIPT)) {
        return "";
    }
    const tmpPdf = path.join(os.tmpdir(), `vayupak_ocr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.pdf`);
    await fs.promises.writeFile(tmpPdf, buffer);
    try {
        const stdout = await new Promise((resolve, reject) => {
            execFile(
                PADDLE_PYTHON_EXE,
                [PADDLE_OCR_SCRIPT, tmpPdf, String(maxPages)],
                { timeout: 60000, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
                (err, out) => {
                    if (err) return reject(err);
                    resolve(out || "");
                }
            );
        });
        const lines = String(stdout).trim().split(/\r?\n/);
        for (let i = lines.length - 1; i >= 0; i--) {
            const line = lines[i].trim();
            if (line.startsWith("{") && line.endsWith("}")) {
                const parsed = JSON.parse(line);
                if (parsed && parsed.success && parsed.text) {
                    return parsed.text;
                }
            }
        }
        return "";
    } catch (err) {
        console.warn("PaddleOCR fallback to Tesseract:", err.message);
        return "";
    } finally {
        await fs.promises.unlink(tmpPdf).catch(() => {});
    }
}

async function ocrPdfPages(buffer, maxPages = 2) {
    const paddleText = await runPaddleOcrOnBuffer(buffer, maxPages);
    if (paddleText && paddleText.trim().length >= 30) {
        return paddleText;
    }
    if (!pdfParseLib || typeof pdfParseLib.PDFParse !== "function") return "";
    const parser = new pdfParseLib.PDFParse({ data: buffer });
    try {
        const info = await parser.getScreenshot({
            partial: Array.from({ length: maxPages }, (_, i) => i + 1),
            scale: 3.0
        });
        const pages = info?.pages || [];
        if (pages.length === 0) return "";
        const worker = await getOcrWorker();
        const texts = [];
        for (const p of pages) {
            if (!p || !p.data) continue;
            const res = await worker.recognize(Buffer.from(p.data));
            if (res?.data?.text) texts.push(res.data.text);
        }
        return texts.join("\n");
    } finally {
        if (typeof parser.destroy === "function") {
            await parser.destroy().catch(() => {});
        }
    }
}

function isSignatureOrStampOnlyLine(line = "") {
    const l = String(line).trim();
    if (!l) return true;
    if (/^\((?:นาย|นาง|นางสาว|ว่าที่|ดร\.|พล\.|ร\.ต\.|พ\.ต\.|ร\.อ\.|น\.ส\.)[^)]{1,60}\)$/.test(l)) return true;
    if (/^(?:ผู้อำนวยการ|หัวหน้าฝ่าย|หัวหน้ากลุ่ม|รองอธิบดี|อธิบดี|ปลัดกระทรวง|รองปลัด|สำเนาถูกต้อง|ลงชื่อ|ผู้ตรวจ|ผู้พิมพ์)/.test(l) && l.length < 70) return true;
    if (/^(?:สป\.?กค\.?\s*(?:รับที่|เลขรับ)|เลขรับ|ลงวันที่.*เวลา\s*\d{3,4}\s*น\.)/.test(l)) return true;
    return false;
}

function countSubstantiveBodyChars(text = "") {
    const bodyLines = String(text)
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l && !isSignatureOrStampOnlyLine(l));
    const joined = bodyLines.join(" ");
    const thaiCount = (joined.match(/[\u0E00-\u0E7F]/g) || []).length;
    const hasOfficialCue = /(?:เรื่อง|เรียน|ตามที่|ด้วย|อาศัยอำนาจ|โดยที่|จึงเรียน|ประกาศ|คำสั่ง|ขอเชิญ|ขอความอนุเคราะห์|มาตรการ|ระเบียบ|มติคณะรัฐมนตรี)/.test(joined);
    return {
        cleanLen: joined.replace(/\s+/g, "").length,
        thaiCount,
        hasOfficialCue
    };
}

/**
 * สกัดข้อความจากไฟล์ PDF หรือ DOCX แบบ 100% Offline ภายในเครื่อง
 * ตรวจจับทั้งไฟล์สแกนล้วน และไฟล์สแกนที่มีลายเซ็น/ตราประทับดิจิทัลแปะทับ (เช่น id 16232)
 * @param {Buffer} buffer
 * @param {string} originalName
 * @returns {Promise<{ text: string, pageCount: number, isScanned: boolean, usedOcr?: boolean }>}
 */
async function extractTextFromFile(buffer, originalName = "") {
    const ext = path.extname(String(originalName)).toLowerCase();

    if (ext === ".pdf") {
        let text = "";
        let pageCount = 0;
        let firstPageText = "";
        if (typeof pdfParseLib === "function") {
            const data = await pdfParseLib(buffer);
            text = data?.text || "";
            pageCount = data?.numpages || 0;
            firstPageText = text;
        } else if (pdfParseLib && typeof pdfParseLib.PDFParse === "function") {
            const parser = new pdfParseLib.PDFParse({ data: buffer });
            try {
                const res = await parser.getText();
                if (Array.isArray(res?.pages) && res.pages.length > 0) {
                    firstPageText = res.pages[0]?.text || "";
                    text = res.pages.map(p => p.text || "").join("\n");
                    pageCount = res?.total || res.pages.length;
                } else {
                    text = res?.text || "";
                    firstPageText = text;
                    pageCount = res?.total || 0;
                }
            } finally {
                if (typeof parser.destroy === "function") {
                    await parser.destroy().catch(() => {});
                }
            }
        }
        text = normalizeThaiText(text);
        firstPageText = normalizeThaiText(firstPageText);

        const bodyStats = countSubstantiveBodyChars(text);
        const page1Stats = countSubstantiveBodyChars(firstPageText);

        // ต้องทำ OCR หากไม่มีเนื้อหาหลัก (หรือมีแค่ลายเซ็นดิจิทัลแปะบนหน้าสแกน)
        const needsOcr =
            bodyStats.cleanLen < 60 ||
            bodyStats.thaiCount < 35 ||
            (bodyStats.thaiCount < 140 && !bodyStats.hasOfficialCue) ||
            (pageCount >= 1 && page1Stats.thaiCount < 45);

        if (needsOcr) {
            try {
                const ocrText = normalizeThaiText(await ocrPdfPages(buffer, Math.min(2, pageCount || 2)));
                const ocrStats = countSubstantiveBodyChars(ocrText);
                if (ocrStats.cleanLen >= 30 && ocrStats.thaiCount > bodyStats.thaiCount) {
                    return {
                        text: ocrText,
                        pageCount,
                        isScanned: false,
                        usedOcr: true
                    };
                }
            } catch (ocrErr) {
                console.warn("OCR fallback error:", ocrErr.message);
            }
            if (bodyStats.cleanLen < 30 || bodyStats.thaiCount < 15) {
                return {
                    text,
                    pageCount,
                    isScanned: true,
                    usedOcr: false
                };
            }
        }
        return {
            text,
            pageCount,
            isScanned: false,
            usedOcr: false
        };
    }

    if (ext === ".docx") {
        const res = await mammoth.extractRawText({ buffer });
        const text = normalizeThaiText(res?.value || "");
        const cleanLen = text.replace(/\s+/g, "").length;
        return {
            text,
            pageCount: 1,
            isScanned: cleanLen < 20,
            usedOcr: false
        };
    }

    return { text: "", pageCount: 0, isScanned: false, usedOcr: false };
}

function cleanLineForOfficialDoc(rawLine = "") {
    let l = normalizeThaiText(rawLine)
        .replace(/[ \t]+/g, " ")
        // ลบขยะ OCR ที่เป็นตัวอักษร/สัญลักษณ์สั้นๆ โดดๆ เช่น lente] a7 รซู)
        .replace(/(?:^|\s)[A-Za-z0-9@&~^*_=+\[\]{}|\\]{1,3}[\]\)}]+(?=\s|$)/g, " ")
        .replace(/(?:^|\s)[A-Za-z@&~^*_=+]{1,3}(?=\s|$)/g, " ")
        .replace(/[ \t]+/g, " ")
        .trim();
    return l;
}

function isRegistryStampLine(line = "") {
    const l = String(line).trim();
    if (!l) return true;
    // ตัวอย่าง: "สำนักงานปลัดกระทรวงการคลัง สป.กค. รับที่ ๒๕๕๕๕ ลงวันที่..." / "สป.กค. เลขรับ 24894" / "13 พย.69 เวลา 1336น."
    if (/(?:สป\.?\s*กค\.?|กค\.?)\s*(?:รับที่|เลขรับ)/.test(l)) return true;
    if (/^เลขรับ\b/.test(l)) return true;
    if (/\bเวลา\s*\d{3,5}\s*น\./.test(l) && l.length < 90) return true;
    if (/^\(สำเนา\)\s*\.?$/.test(l)) return true;
    return false;
}

function cleanLinesForSummary(rawText = "") {
    return normalizeThaiText(rawText)
        .replace(/\r\n/g, "\n")
        // แยกหัวข้อราชการสำคัญขึ้นบรรทัดใหม่กรณี OCR อ่านมารวมบรรทัดเดียวกัน
        .replace(/[ \t]+(?=(?:เรื่อง|เรียน|อ้างถึง|สิ่งที่ส่งมาด้วย)\s+)/g, "\n")
        .split("\n")
        .map(cleanLineForOfficialDoc)
        .filter(line => {
            if (!line) return false;
            if (/^[-–—]?\s*\d+\s*[-–—]?$/.test(line)) return false;
            if (/^หน้า\s*\d+(\s*\/\s*\d+)?$/.test(line)) return false;
            if (isRegistryStampLine(line)) return false;
            const thaiCount = (line.match(/[\u0E00-\u0E7F]/g) || []).length;
            const wordCount = (line.match(/[A-Za-z0-9\u0E00-\u0E7F]{2,}/g) || []).length;
            if (thaiCount === 0 && line.length < 15) return false;
            if (thaiCount < 4 && wordCount <= 2 && line.length < 25) return false;
            return true;
        });
}

function extractOfficialDocNo(lines = []) {
    for (let i = 0; i < Math.min(lines.length, 35); i++) {
        const l = lines[i];
        if (/(?:รับที่|เลขรับ|อ้างถึง|สิ่งที่ส่งมาด้วย)/.test(l)) continue;

        // 1) รูปแบบ "ที่ กค 0411.6/ว 885" หรือ "ที่ วคก.1/2569" หรือ "คำสั่ง...ที่ 2355/2569"
        const m1 = l.match(/(?:คำสั่ง[^\s]{0,30}\s+ที่|ประกาศ[^\s]{0,30}\s+ที่|ที่)\s+([ก-ฮ]{1,6}(?:\.[ก-ฮ0-9]+)*\s*[0-9๐-๙.-]+(?:\s*\/\s*(?:ว\s*)?[0-9๐-๙.-]+)?|[0-9๐-๙]+\s*\/\s*[0-9๐-๙]{4})/);
        if (m1 && m1[1]) {
            const candidate = thaiDigitsToAscii(m1[1]).replace(/\s+/g, " ").replace(/\/$/, "").trim();
            if (candidate.length >= 4 && /\d/.test(candidate)) {
                return candidate;
            }
        }

        // 2) รูปแบบเลขหนังสือแบบเก่าขึ้นต้นด้วยเลขเช่น "121/2569 ว ..." หรือ "2355/2569"
        const m2 = l.match(/\b([0-9๐-๙]{1,5}\/[2๒][5๕][0-9๐-๙]{2})\b/);
        if (m2 && m2[1]) {
            return thaiDigitsToAscii(m2[1]);
        }
    }
    return "";
}

function extractOfficialDocDate(lines = []) {
    const fullText = lines.slice(0, 60).join("\n");
    const monthNamesPattern = Object.keys(THAI_MONTH_INDEX)
        .map(k => k.replace(/\./g, "\\."))
        .join("|");
    const dateRegex = new RegExp(
        `(?:ลงวันที่|สั่ง\\s*ณ\\s*วันที่|ประกาศ\\s*ณ\\s*วันที่|ลว\\.?)\\s*([0-9๐-๙]{1,2})\\s+(${monthNamesPattern})\\s+([0-9๐-๙]{2,4})`,
        "g"
    );

    let m;
    while ((m = dateRegex.exec(fullText)) !== null) {
        const day = parseInt(thaiDigitsToAscii(m[1]), 10);
        const month = THAI_MONTH_INDEX[m[2]] || THAI_MONTH_INDEX[m[2].replace(/\.$/, "")];
        let yearRaw = parseInt(thaiDigitsToAscii(m[3]), 10);
        if (!day || day < 1 || day > 31 || !month || !yearRaw) continue;
        if (yearRaw >= 50 && yearRaw < 100) yearRaw += 2500;
        // ป้องกันเลขปีที่ OCR เพี้ยน เช่น 25205 หรือต่ำกว่า พ.ศ. 2550
        if (yearRaw < 2550 || yearRaw > 2650) continue;
        const ceYear = yearRaw - 543;
        const pad = n => String(n).padStart(2, "0");
        return {
            ymd: `${ceYear}-${pad(month)}-${pad(day)}`,
            th: `${day} ${THAI_SHORT_MONTHS[month - 1]} ${yearRaw}`
        };
    }
    return null;
}

function extractOfficialPeriod(fullText = "") {
    const asciiText = thaiDigitsToAscii(fullText);
    const monthNamesPattern = Object.keys(THAI_MONTH_INDEX)
        .map(k => k.replace(/\./g, "\\."))
        .join("|");
    const rangeRegex = new RegExp(
        `(?:ระหว่างวันที่|ตั้งแต่วันที่|ภายในวันที่)\\s*([0-9]{1,2}\\s+(?:${monthNamesPattern})(?:\\s+[0-9]{2,4})?(?:\\s*(?:ถึง|-|–)\\s*(?:วันที่)?\\s*[0-9]{1,2}\\s+(?:${monthNamesPattern})\\s+[0-9]{2,4})?)`,
        "i"
    );
    const m = asciiText.match(rangeRegex);
    if (m && m[1]) {
        const candidate = m[1].replace(/\s+/g, " ").trim();
        // กรองปี พ.ศ. ที่ OCR อ่านผิด เช่น 2525 หรือ 25205
        const years = candidate.match(/\b25\d{2}\b/g) || [];
        if (years.some(y => Number(y) < 2555 || Number(y) > 2650)) {
            return "";
        }
        return candidate.slice(0, 100);
    }
    return "";
}

/**
 * สรุปใจความสำคัญของหนังสือราชการไทยแบบ Extractive (ตรงตามเนื้อหาเอกสาร 100% ไม่ออกเน็ต)
 * @param {string} rawText
 * @param {string} filename
 * @returns {{ summary: string, suggestedTitle: string, docNo: string, docDate: string, docDateTh: string, period: string }}
 */
function summarizeThaiOfficialDoc(rawText, filename = "") {
    if (!rawText || !rawText.trim()) {
        return { summary: "", suggestedTitle: "", docNo: "", docDate: "", docDateTh: "", period: "" };
    }

    const lines = cleanLinesForSummary(rawText);
    const docNo = extractOfficialDocNo(lines);
    const docDateInfo = extractOfficialDocDate(lines);
    let subject = "";
    let refLine = "";
    let headerEndIdx = 0;

    for (let i = 0; i < Math.min(lines.length, 35); i++) {
        const l = lines[i];
        if (/^(?:เรื่อง|เรียน|อ้างถึง|สิ่งที่ส่งมาด้วย)\s+/.test(l)) {
            headerEndIdx = Math.max(headerEndIdx, i + 1);
        }
        if (!subject && /^เรื่อง\s+/.test(l)) {
            subject = l.replace(/^เรื่อง\s+/, "").trim();
            if (
                i + 1 < lines.length &&
                !/^(เรียน|อ้างถึง|สิ่งที่ส่งมาด้วย|ตามที่|ด้วย|อาศัยอำนาจ|โดยที่)/.test(lines[i + 1]) &&
                lines[i + 1].length > 4 &&
                lines[i + 1].length < 120
            ) {
                subject += " " + lines[i + 1];
                headerEndIdx = Math.max(headerEndIdx, i + 2);
            }
        }
        if (!refLine && /^อ้างถึง\s+/.test(l)) {
            refLine = l.replace(/^อ้างถึง\s+/, "").trim();
        }
    }

    // หาจุดเริ่มต้นเนื้อหาหลักของหนังสือ (ต้องอยู่หลังส่วนหัว เรื่อง/เรียน เสมอ เพื่อไม่เอาที่อยู่หัวกระดาษมาปน)
    let bodyStartIdx = headerEndIdx;
    for (let i = headerEndIdx; i < lines.length; i++) {
        if (/^(?:ตามที่|ด้วย|เนื่องจาก|อาศัยอำนาจ|โดยที่|อนุสนธิ|สำนักงาน|กระทรวง|กรม|ขอเชิญ|ขอความ)/.test(lines[i])) {
            bodyStartIdx = i;
            break;
        }
    }

    const bodyLines = [];
    let totalChars = 0;
    const stopRegex = /^(?:ขอแสดงความนับถือ|สั่ง\s*ณ\s*วันที่|ประกาศ\s*ณ\s*วันที่|ทั้งนี้\s*ตั้งแต่บัดนี้|สำเนาถูกต้อง|บัญชีรายชื่อแนบท้าย|รายชื่อผู้เข้า)/;
    let consecutiveListLines = 0;

    for (let i = bodyStartIdx; i < lines.length; i++) {
        const line = lines[i];
        if (stopRegex.test(line)) {
            if (/^(?:สั่ง\s*ณ\s*วันที่|ประกาศ\s*ณ\s*วันที่)/.test(line) && bodyLines.length > 0) {
                bodyLines.push(line);
            }
            break;
        }
        if (isSignatureOrStampOnlyLine(line)) continue;

        if (/^\d+\.\s*(?:นาย|นาง|นางสาว|ว่าที่|ดร\.)/.test(line)) {
            consecutiveListLines++;
            if (consecutiveListLines > 3) {
                bodyLines.push("... (มีรายละเอียดรายชื่อเพิ่มเติมในเอกสารแนบ)");
                break;
            }
        } else {
            consecutiveListLines = 0;
        }

        if (/^(?:ที่|เรื่อง|เรียน|อ้างถึง|สิ่งที่ส่งมาด้วย)\s/.test(line) && i < bodyStartIdx + 2) {
            continue;
        }

        bodyLines.push(line);
        totalChars += line.length;
        if (totalChars >= 1500 || bodyLines.length >= 18) {
            break;
        }
    }

    const fullCleanText = lines.join("\n");
    const period = extractOfficialPeriod(fullCleanText);

    // คัดประโยคใจความสำคัญ (ตัดอารัมภบททางกฎหมายยาวๆ เช่น "อาศัยอำนาจตามความใน..." ออกเมื่อมีเนื้อหาหลักอื่น)
    const filteredBody = bodyLines.filter(l => {
        if (bodyLines.length <= 2) return true;
        if (/^(?:อาศัยอำนาจ|และที่แก้ไขเพิ่มเติม|กฎ\s*ก\.พ\.|ตามพระราชบัญญัติ)/.test(l) && l.length > 60) {
            return false;
        }
        return true;
    });
    const chosenLines = filteredBody.length > 0 ? filteredBody : bodyLines;
    const coreBody = chosenLines.join(" ").replace(/\s+/g, " ").trim();

    function trimCleanlyWithoutEllipsis(text, maxLen = 900) {
        const clean = String(text || "").replace(/\s+/g, " ").trim();
        if (clean.length <= maxLen) return clean;
        const slice = clean.slice(0, maxLen);
        // หาจุดจบประโยค/วลีที่สมบูรณ์ (เว้นวรรค) เพื่อไม่ตัดกลางคำและไม่ใส่ ...
        const lastSpace = slice.lastIndexOf(" ");
        if (lastSpace > Math.floor(maxLen * 0.5)) {
            return slice.slice(0, lastSpace).trim();
        }
        return slice.trim();
    }

    let whatText = "";
    if (subject && coreBody) {
        const shortBody = trimCleanlyWithoutEllipsis(coreBody, 450);
        whatText = `${subject}\n${shortBody}`;
    } else if (subject) {
        whatText = subject;
    } else if (coreBody) {
        whatText = trimCleanlyWithoutEllipsis(coreBody, 520);
    } else {
        const nonSig = lines.filter(l => !isSignatureOrStampOnlyLine(l));
        whatText = trimCleanlyWithoutEllipsis(nonSig.slice(0, 6).join(" "), 400) || "-";
    }

    const summaryParts = [];
    if (whatText && whatText !== "-") {
        summaryParts.push(whatText);
    }
    if (refLine) {
        summaryParts.push(`อ้างถึง: ${refLine}`);
    }
    if (period) {
        summaryParts.push(`กำหนดการ: ${period}`);
    }

    let summary = summaryParts.join("\n").trim();
    if (summary.length > 1000) {
        summary = trimCleanlyWithoutEllipsis(summary, 1000);
    }

    const suggestedTitle = subject || (filename ? filename.replace(/\.[^/.]+$/, "") : "");
    return {
        summary,
        suggestedTitle,
        docNo,
        docDate: docDateInfo ? docDateInfo.ymd : "",
        docDateTh: docDateInfo ? docDateInfo.th : "",
        period
    };
}

/**
 * ตรวจสอบ Endpoint AI เพื่อป้องกันข้อมูลราชการรั่วไหลออกนอกองค์กรโดยไม่ตั้งใจ
 */
function isPrivateOrLocalAiUrl(urlStr) {
    try {
        const u = new URL(urlStr);
        if (u.protocol !== "http:" && u.protocol !== "https:") return false;
        const host = u.hostname.toLowerCase();
        if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true;
        if (host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) return true;
        if (net.isIPv4(host)) {
            const [a, b] = host.split(".").map(Number);
            if (a === 10) return true;
            if (a === 172 && b >= 16 && b <= 31) return true;
            if (a === 192 && b === 168) return true;
            if (a === 127) return true;
        }
        return false;
    } catch (_) {
        return false;
    }
}

/**
 * ตรวจสอบความถูกต้องของผลลัพธ์จาก AI เทียบกับข้อความต้นฉบับ ป้องกันการแต่งเลขที่หนังสือหรือข้อมูลเท็จ
 */
function verifyAiResultAgainstSource(aiJson, sourceText, fallbackResult) {
    const cleanSource = thaiDigitsToAscii(String(sourceText || "")).replace(/\s+/g, " ");
    const out = { ...fallbackResult };

    if (aiJson && typeof aiJson.summary === "string" && aiJson.summary.trim().length >= 20) {
        let s = normalizeThaiText(aiJson.summary.trim());
        if (s.length > 1000) s = s.slice(0, 997).trim() + "...";
        out.summary = s;
    }

    if (aiJson && typeof aiJson.doc_no === "string" && aiJson.doc_no.trim()) {
        const aiDocNo = thaiDigitsToAscii(aiJson.doc_no.trim());
        const digitsOnly = aiDocNo.replace(/[^0-9/.-]/g, "");
        // ยอมรับเลขที่หนังสือจาก AI เฉพาะเมื่อตัวเลขสำคัญปรากฏจริงในต้นฉบับเท่านั้น
        if (digitsOnly.length >= 3 && cleanSource.includes(digitsOnly)) {
            out.docNo = aiDocNo;
        }
    }

    if (aiJson && typeof aiJson.period === "string" && aiJson.period.trim()) {
        const aiPeriod = aiJson.period.trim();
        const dayMatch = thaiDigitsToAscii(aiPeriod).match(/\d{1,2}/);
        if (dayMatch && cleanSource.includes(dayMatch[0])) {
            out.period = aiPeriod.slice(0, 100);
        }
    }

    return out;
}

async function callPrivateLocalAi(sourceText, fallbackResult) {
    const aiEnabled = String(process.env.AI_ENABLED || "").toLowerCase() === "true";
    const baseUrl = String(process.env.AI_BASE_URL || "").trim();
    const model = String(process.env.AI_MODEL || "scb10x/typhoon2.1-gemma3-4b").trim();
    const allowExternal = String(process.env.AI_ALLOW_EXTERNAL || "").toLowerCase() === "true";
    const timeoutMs = Math.max(5000, parseInt(process.env.AI_TIMEOUT_MS || "25000", 10) || 25000);

    if (!aiEnabled || !baseUrl) return null;
    if (!allowExternal && !isPrivateOrLocalAiUrl(baseUrl)) {
        console.warn("[AI Privacy Guard] Blocked non-private AI_BASE_URL:", baseUrl);
        return null;
    }

    const lines = cleanLinesForSummary(sourceText);
    const cleaned = lines.join("\n");
    if (!cleaned || cleaned.length < 40) return null;

    // ตัดข้อความส่วนหัว+ท้ายเพื่อให้เร็วและไม่เกิน Context
    const excerpt = cleaned.length > 6000
        ? `${cleaned.slice(0, 4500)}\n...\n${cleaned.slice(-1500)}`
        : cleaned;

    const systemPrompt = [
        "คุณคือผู้ช่วยสรุปหนังสือราชการไทยของกระทรวงการคลัง",
        "กฎเคร่งครัด:",
        "1. สรุปเฉพาะข้อเท็จจริงที่ปรากฏอยู่ในข้อความเอกสารที่ให้เท่านั้น ห้ามคาดเดา ห้ามแต่งเลขที่หนังสือ วันที่ ชื่อบุคคล หรือข้อมูลที่ไม่มีในเอกสาร",
        "2. ตอบเป็น JSON รูปแบบ {\"summary\":\"...\",\"doc_no\":\"...\",\"period\":\"...\"} เท่านั้น",
        "3. summary ต้องเป็นภาษาไทยราชการที่อ่านเข้าใจง่าย กระชับ 2-5 บรรทัด ระบุ ใคร/เรื่องอะไร/เพื่ออะไร/กำหนดการ(ถ้ามี)"
    ].join("\n");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const normalizedBase = baseUrl.replace(/\/$/, "");
        const isOllama = !normalizedBase.endsWith("/chat/completions") && !normalizedBase.endsWith("/v1");
        const endpoint = isOllama
            ? `${normalizedBase}/api/chat`
            : (normalizedBase.endsWith("/v1") ? `${normalizedBase}/chat/completions` : normalizedBase);

        const bodyPayload = isOllama
            ? {
                model,
                stream: false,
                format: "json",
                options: { temperature: 0 },
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: `ข้อความจากเอกสารราชการ:\n${excerpt}` }
                ]
            }
            : {
                model,
                temperature: 0,
                response_format: { type: "json_object" },
                messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: `ข้อความจากเอกสารราชการ:\n${excerpt}` }
                ]
            };

        const headers = { "Content-Type": "application/json" };
        if (process.env.AI_API_KEY) {
            headers.Authorization = `Bearer ${process.env.AI_API_KEY}`;
        }

        const res = await fetch(endpoint, {
            method: "POST",
            headers,
            body: JSON.stringify(bodyPayload),
            signal: controller.signal
        });
        if (!res.ok) return null;
        const data = await res.json();
        const rawContent = data?.message?.content || data?.choices?.[0]?.message?.content || "";
        const jsonMatch = String(rawContent).match(/\{[\s\S]*\}/);
        if (!jsonMatch) return null;
        const parsed = JSON.parse(jsonMatch[0]);
        return verifyAiResultAgainstSource(parsed, cleaned, fallbackResult);
    } catch (err) {
        console.warn("Private AI fallback:", err.message);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/**
 * สรุปเอกสารครบวงจร: ใช้กฎตรวจสอบภาษาไทยภายในเครื่องเป็นฐาน + เรียก Private Local AI (ถ้าเปิดใช้) พร้อม Grounding Cross-Check
 */
async function summarizeThaiOfficialDocSmart(extracted, filename = "") {
    const rawText = typeof extracted === "string" ? extracted : (extracted?.text || "");
    const usedOcr = Boolean(typeof extracted === "object" && extracted?.usedOcr);
    const baseResult = summarizeThaiOfficialDoc(rawText, filename);

    const aiVerified = await callPrivateLocalAi(rawText, baseResult);
    if (aiVerified) {
        return {
            ...aiVerified,
            method: usedOcr ? "private_ai_ocr" : "private_ai_text",
            privacyMode: "on-premise-private",
            usedOcr
        };
    }

    return {
        ...baseResult,
        method: usedOcr ? "extractive_ocr" : "extractive_text",
        privacyMode: "offline-100-percent",
        usedOcr
    };
}

module.exports = {
    extractTextFromFile,
    summarizeThaiOfficialDoc,
    summarizeThaiOfficialDocSmart,
    normalizeThaiText,
    closeOcrWorker,
    isPrivateOrLocalAiUrl
};
