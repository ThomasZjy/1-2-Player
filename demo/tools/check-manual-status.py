#!/usr/bin/env python3
"""v1.4.1 手册发布状态只读检查（不修改任何文件）。

扫描手册四段源 / 完整 HTML / PDF 是否残留候选阶段发布状态文案，并核对 1.4.1 版本标记、
归档的 1.4.0 手册与页数。用于 T25 验收自动化；也可单独运行：
  python demo/tools/check-manual-status.py [--root <repo>] [--json]
依赖：pypdf（本机 bundled Python 3.12 + pypdf 6.21.4 已验证；缺失时 PDF 检查判失败并写明原因）。
退出码：0 全部通过 / 1 有失败。
"""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

DEFAULT_ROOT = Path(__file__).resolve().parent.parent.parent
ARCHIVE_140_PDF_SHA = "f3c8be6e7fb9e024fec277a240584922dbee07c88b29dc1b46c4562bbaa380a9"

# 只匹配候选/未发布阶段的旧状态文案；不误伤“1.4.1 仅修正…残留的候选阶段发布状态文案”这类说明句。
BANNED = [
    ("候选版", r"候选版"),
    ("1.4.0 候选", r"1\.4\.0\s*候选"),
    ("尚未打 tag", r"尚未打\s*tag"),
    ("尚未对外发布", r"尚未对外发布"),
    ("未上传 Release", r"未上传\s*Release"),
    ("对外最新发布", r"对外最新发布"),
    ("尚未发布", r"尚未发布"),
    ("仍为 v1.3.3", r"仍为\s*v?1\.3\.3"),
]


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def stale_hits(text: str):
    out = []
    for label, pat in BANNED:
        n = len(re.findall(pat, text))
        if n:
            out.append({"phrase": label, "count": n})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(DEFAULT_ROOT))
    ap.add_argument("--json", action="store_true", dest="as_json")
    args = ap.parse_args()
    root = Path(args.root).resolve()
    kb = root / "docs" / "知识库"
    arch = kb / "archive"
    checks = []
    data = {}

    def add(name, ok, detail):
        checks.append({"name": name, "pass": bool(ok), "detail": detail})

    src_names = ["manual-head.html", "manual-body1.html", "manual-body2.html", "manual-tail.html"]
    src_paths = [kb / n for n in src_names]
    missing = [n for n, p in zip(src_names, src_paths) if not p.is_file()]
    if missing:
        add("t25-manual-sources-present", False, {"missing": missing})
        return finish(checks, data, args.as_json, root)
    sources = {n: p.read_text(encoding="utf-8") for n, p in zip(src_names, src_paths)}
    src_all = "\n".join(sources[n] for n in src_names)
    head = sources["manual-head.html"]
    tail = sources["manual-tail.html"]
    src_hits = stale_hits(src_all)
    data["sourceStale"] = src_hits
    add("t25-manual-sources-status-clean", not src_hits, {"stale": src_hits})
    add(
        "t25-manual-sources-141-markers",
        ("版本 v1.4.1" in head) and ("文档更正版" in head) and ("1.4.0 已发布功能" in tail) and ("v1.4.1（2026-12-20 文档更正版" in tail),
        {"head_has_version": "版本 v1.4.1" in head, "head_has_correction": "文档更正版" in head, "tail_has_published_140": "1.4.0 已发布功能" in tail, "tail_has_footer_141": "v1.4.1（2026-12-20 文档更正版" in tail},
    )

    html_path = kb / "1-2-Player-使用手册-1.4.1.html"
    html = html_path.read_text(encoding="utf-8") if html_path.is_file() else ""
    html_same = html == "\n".join(sources[n] for n in src_names)
    html_hits = stale_hits(html)
    data["htmlStale"] = html_hits
    add("t25-manual-html-present-and-matches-sources", html_path.is_file() and html_same, {"exists": html_path.is_file(), "bytes": html_path.stat().st_size if html_path.is_file() else 0, "matches_sources": html_same})
    add("t25-manual-html-status-clean", html_path.is_file() and not html_hits, {"stale": html_hits})
    add("t25-manual-html-141-markers", ("版本 v1.4.1" in html) and ("文档更正版" in html) and ("1.4.0 已发布功能" in html), {"has_version": "版本 v1.4.1" in html, "has_correction": "文档更正版" in html, "has_published_140": "1.4.0 已发布功能" in html})

    pdf_path = kb / "1-2-Player-使用手册-1.4.1.pdf"
    pdf_ok = pdf_path.is_file() and pdf_path.read_bytes()[:5] == b"%PDF-"
    pdf_info = {"exists": pdf_path.is_file(), "bytes": pdf_path.stat().st_size if pdf_path.is_file() else 0}
    if not pdf_ok:
        add("t25-manual-pdf-141-readable", False, pdf_info)
    else:
        try:
            from pypdf import PdfReader
            reader = PdfReader(str(pdf_path))
            pages = [p.extract_text() or "" for p in reader.pages]
            n = len(pages)
            all_text = "\n".join(pages)
            pdf_hits = stale_hits(all_text)
            pdf_sha = sha256_file(pdf_path)
            data["pdf"] = {"pages": n, "chars": len(all_text), "stale": pdf_hits, "sha256": pdf_sha}
            add("t25-manual-pdf-141-readable", True, {"pages": n, "chars": len(all_text)})
            add("t25-manual-pdf-141-68-pages", n == 68 and len(all_text) > 40000, {"pages": n, "chars": len(all_text)})
            add("t25-manual-pdf-status-clean", not pdf_hits, {"stale": pdf_hits})
            v141 = all_text.count("v1.4.1")
            corr = all_text.count("文档更正版")
            pub140 = all_text.count("1.4.0 已发布")
            add("t25-manual-pdf-141-text-markers", v141 >= 5 and corr >= 5 and pub140 >= 2, {"v1_4_1": v141, "correction": corr, "published_140": pub140})
            # 1.4.0 手册曾出问题的 5 页：p1/p4/p64/p66/p68，逐页复核（PDF 页码从 1 起）。
            page_specs = [(1, "版本 v1.4.1", True), (4, "1.4.1 仅修正", True), (64, "1.4.0 已发布功能", True), (66, "1.4.0 已发布功能", True), (68, "v1.4.1", True)]
            per_page = []
            pages_ok = True
            for pno, marker, expect in page_specs:
                txt = pages[pno - 1] if pno - 1 < n else ""
                hits = stale_hits(txt)
                has = marker in txt
                if hits or (expect and not has):
                    pages_ok = False
                snippet = re.sub(r"\s+", " ", txt)
                if pno == 1:
                    idx = snippet.find("版本 v1.4.1")
                elif pno == 4:
                    idx = snippet.find("1.4.1 仅修正")
                else:
                    idx = snippet.find(marker)
                per_page.append({"page": pno, "marker": marker, "hasMarker": has, "stale": hits, "snippet": snippet[max(0, idx): max(0, idx) + 110] if idx >= 0 else snippet[:110]})
            data["pdfPages"] = per_page
            add("t25-manual-pdf-five-previously-stale-pages-corrected", pages_ok, {"pages": per_page})
        except Exception as exc:  # noqa: BLE001
            add("t25-manual-pdf-141-readable", False, {"error": f"{type(exc).__name__}: {exc}"})

    if "pdf" not in data:
        add("t25-manual-pdf-141-readable", False, {"error": "pypdf unavailable or PDF unreadable; set PYTHON to bundled python with pypdf"})

    arch_pdf = arch / "1-2-Player-使用手册-1.4.0.pdf"
    arch_html = arch / "1-2-Player-使用手册-1.4.0.html"
    root_pdf = kb / "1-2-Player-使用手册-1.4.0.pdf"
    root_html = kb / "1-2-Player-使用手册-1.4.0.html"
    arch_ok = arch_pdf.is_file() and arch_html.is_file() and not root_pdf.exists() and not root_html.exists()
    arch_sha = sha256_file(arch_pdf) if arch_pdf.is_file() else None
    add("t25-manual-140-archived-and-root-cleared", arch_ok and arch_sha == ARCHIVE_140_PDF_SHA, {"arch_pdf": arch_pdf.is_file(), "arch_html": arch_html.is_file(), "root_pdf_gone": not root_pdf.exists(), "root_html_gone": not root_html.exists(), "archive_pdf_sha256": arch_sha})
    new_pdf_sha = sha256_file(pdf_path) if pdf_ok else None
    add("t25-manual-141-pdf-differs-from-140", bool(new_pdf_sha) and new_pdf_sha != ARCHIVE_140_PDF_SHA and new_pdf_sha == data.get("pdf", {}).get("sha256"), {"sha256": new_pdf_sha})

    finish(checks, data, args.as_json, root)


def finish(checks, data, as_json, root):
    failed = sum(1 for c in checks if not c["pass"])
    payload = {"ok": failed == 0, "root": str(root), "checks": checks, "data": data, "failed": failed}
    if as_json:
        print(json.dumps(payload, ensure_ascii=True))
    else:
        for c in checks:
            print(("PASS " if c["pass"] else "FAIL ") + c["name"])
            if not c["pass"]:
                print("  " + json.dumps(c["detail"], ensure_ascii=False)[:1200])
        print("MANUAL_STATUS_FAILED=" + str(failed))
    sys.exit(0 if failed == 0 else 1)


if __name__ == "__main__":
    main()
