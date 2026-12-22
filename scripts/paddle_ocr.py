import sys
import os
import json
import tempfile
import fitz  # PyMuPDF
from paddleocr import PaddleOCR

os.environ.setdefault("DISABLE_MODEL_SOURCE_CHECK", "True")

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")


def extract_lines_from_result(result):
    lines = []
    if not result:
        return lines
    for item in result:
        # PaddleOCR 3.x dict / OCRResult
        if isinstance(item, dict):
            rec_texts = item.get("rec_texts") or []
            for t in rec_texts:
                if t and str(t).strip():
                    lines.append(str(t).strip())
            continue
        if hasattr(item, "get"):
            rec_texts = item.get("rec_texts") or []
            for t in rec_texts:
                if t and str(t).strip():
                    lines.append(str(t).strip())
            continue
        # PaddleOCR 2.x list format
        if isinstance(item, list):
            for det in item:
                if isinstance(det, (list, tuple)) and len(det) >= 2:
                    txt_part = det[1]
                    if isinstance(txt_part, (list, tuple)) and len(txt_part) >= 1 and txt_part[0]:
                        lines.append(str(txt_part[0]).strip())
    return lines


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"success": False, "error": "Missing file path"}, ensure_ascii=False))
        sys.exit(1)

    pdf_path = sys.argv[1]
    max_pages = int(sys.argv[2]) if len(sys.argv) > 2 else 2

    ocr = PaddleOCR(
        lang="th",
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=True,
        enable_mkldnn=False
    )
    doc = fitz.open(pdf_path)
    all_lines = []

    with tempfile.TemporaryDirectory() as tmpdir:
        page_limit = min(len(doc), max_pages)
        for i in range(page_limit):
            page = doc.load_page(i)
            pix = page.get_pixmap(dpi=260)
            img_path = os.path.join(tmpdir, f"page_{i+1}.png")
            pix.save(img_path)
            res = ocr.predict(img_path) if hasattr(ocr, "predict") else ocr.ocr(img_path)
            all_lines.extend(extract_lines_from_result(res))

    print(json.dumps({"success": True, "text": "\n".join(all_lines)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
