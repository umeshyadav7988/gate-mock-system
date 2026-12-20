#!/usr/bin/env python3
"""
Build GATE mock-test papers from question-paper PDFs and answer-key PDFs.

For every paper it:
  1. downloads the PDFs (or uses local files) into tools/.cache/
  2. finds each question ("Q.1", "Q. 1", ...) and crops it into papers/<id>/q/qN.png
  3. reads the official answer key (type, section, key/range, marks)
  4. guesses each question's subject from its text
  5. writes papers/<id>/paper.json and updates papers/index.json

Usage
  python tools/build_papers.py                 # build everything in tools/sources.json
  python tools/build_papers.py --only cs-2024-s1 cs-2023
  python tools/build_papers.py --force         # rebuild papers that already exist
  python tools/build_papers.py --add --id cs-2026-s1 --title "GATE CS 2026 · Set 1" \
        --year 2026 --qp path/or/url/paper.pdf --key path/or/url/key.pdf
"""
import argparse, json, re, shutil, sys, unicodedata, urllib.request
from collections import Counter
from pathlib import Path

import numpy as np
import pdfplumber
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PAPERS = ROOT / "papers"
CACHE = Path(__file__).resolve().parent / ".cache"
SCALE = 2.0  # render at 144 dpi

# ---------------------------------------------------------------- download
def fetch(src: str, name: str) -> Path:
    if not re.match(r"https?://", src):
        p = Path(src)
        if not p.exists():
            raise FileNotFoundError(src)
        return p
    CACHE.mkdir(exist_ok=True)
    dest = CACHE / name
    if dest.exists() and dest.stat().st_size > 1000:
        return dest
    req = urllib.request.Request(src, headers={"User-Agent": "Mozilla/5.0 (gate-mock builder)"})
    with urllib.request.urlopen(req, timeout=120) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f)
    if dest.read_bytes()[:4] != b"%PDF":
        dest.unlink()
        raise ValueError(f"not a PDF: {src}")
    return dest

# ---------------------------------------------------------------- page layout
def lines_of(page):
    rows = {}
    for w in page.extract_words(keep_blank_chars=False, use_text_flow=False):
        rows.setdefault(round(w["top"] / 3), []).append(w)
    out = []
    for ws in rows.values():
        ws.sort(key=lambda w: w["x0"])
        out.append((min(w["top"] for w in ws), max(w["bottom"] for w in ws), " ".join(w["text"] for w in ws)))
    return out

def content_band(pdf):
    """Find the repeated header/footer (text lines and logos) and return (top, bottom) in points."""
    n = len(pdf.pages)
    h = pdf.pages[0].height
    seen = Counter()
    where = {}
    for p in pdf.pages:
        keys = set()
        for top, bot, txt in lines_of(p):
            k = ("t", round(top), re.sub(r"\d+", "#", txt))
            keys.add(k); where[k] = (top, bot)
        for im in p.images:
            k = ("i", round(im["top"]), round(im["bottom"]), round(im["x0"]))
            keys.add(k); where[k] = (im["top"], im["bottom"])
        seen.update(keys)
    top, bottom = h * 0.03, h * 0.97
    if n >= 3:
        for k, c in seen.items():
            if c >= max(3, 0.6 * n):
                t, b = where[k]
                if b < h * 0.22:
                    top = max(top, b + 1)
                elif t > h * 0.78:
                    bottom = min(bottom, t - 1)
    return top, bottom

LABEL = re.compile(r"^Q\.?\s*(\d{1,3})[.:)]?$", re.I)
RANGE_WORDS = {"–", "-", "—", "to", "TO", "To"}

def find_anchors(pdf, top, bottom):
    cands = []
    for pi, p in enumerate(pdf.pages):
        ws = p.extract_words()
        for i, w in enumerate(ws):
            if not (top <= w["top"] <= bottom):
                continue
            t = w["text"]
            num, nxt = None, None
            m = LABEL.match(t)
            if m:
                num = int(m.group(1)); nxt = ws[i + 1] if i + 1 < len(ws) else None
            elif t in ("Q", "Q.", "Q.No.") and i + 1 < len(ws) and ws[i + 1]["text"].rstrip(".").isdigit() \
                    and abs(ws[i + 1]["top"] - w["top"]) < 3:
                num = int(ws[i + 1]["text"].rstrip(".")); nxt = ws[i + 2] if i + 2 < len(ws) else None
            if num is None:
                continue
            same_line = nxt is not None and abs(nxt["top"] - w["top"]) < 3
            is_range = same_line and (nxt["text"] in RANGE_WORDS or nxt["text"].upper().startswith("Q"))
            cands.append(dict(page=pi, top=w["top"], x0=w["x0"], num=num, kind="h" if is_range else "q"))
    qs = [c for c in cands if c["kind"] == "q"]
    if not qs:
        return []
    mode = Counter(round(c["x0"]) for c in qs).most_common(1)[0][0]
    keep = [c for c in cands if (c["kind"] == "q" and abs(c["x0"] - mode) < 8) or (c["kind"] == "h" and c["x0"] <= mode + 8)]
    keep.sort(key=lambda c: (c["page"], c["top"]))
    out, last = [], 0
    for c in keep:
        if c["kind"] == "h":
            out.append(c); continue
        if c["num"] > last:
            out.append(c); last = c["num"]
    return out

def box_top(page, a_top):
    """Start a crop a little above the label, or at a table border just above it."""
    best = a_top - 6
    for ln in list(page.lines) + list(page.rects) + list(page.edges):
        t = ln.get("top", 0)
        if a_top - 24 <= t <= a_top - 1:
            best = min(best, t - 2)
    return best

def crop_questions(pdf, anchors, top, bottom, outdir):
    imgs, texts = {}, {}
    cache = {}
    def render(i):
        if i not in cache:
            cache.clear()
            cache[i] = pdf.pages[i].to_image(resolution=72 * SCALE).original.convert("L")
        return cache[i]
    w = pdf.pages[0].width
    qs = [a for a in anchors if a["kind"] == "q"]
    left = max(0.0, min(a["x0"] for a in qs) - 14) if qs else w * 0.04
    right = w - max(w * 0.03, left * 0.6)
    starts = [(a, box_top(pdf.pages[a["page"]], a["top"])) for a in anchors]
    for k, (a, y0) in enumerate(starts):
        if a["kind"] != "q":
            continue
        if k + 1 < len(starts):
            nb, ny = starts[k + 1][0]["page"], starts[k + 1][1]
        else:
            nb, ny = len(pdf.pages) - 1, bottom
        parts, txt, i, y = [], [], a["page"], max(y0, top)
        while True:
            end = ny if i == nb else bottom
            if end - y > 4:
                im = render(i)
                parts.append(np.array(im.crop((int(left * SCALE), int(y * SCALE), int(right * SCALE), int(end * SCALE)))))
                try:
                    txt.append(pdf.pages[i].crop((left, y, right, end)).extract_text() or "")
                except Exception:
                    pass
            if i >= nb:
                break
            i += 1; y = top
        if not parts:
            continue
        arr = np.vstack(parts)
        dark = (arr < 200).any(axis=1)
        keep, run = [], 0
        for r, d in enumerate(dark):
            run = 0 if d else run + 1
            if run <= 24:
                keep.append(r)
        arr = arr[keep]
        rows = np.where((arr < 200).any(axis=1))[0]
        cols = np.where((arr < 200).any(axis=0))[0]
        if len(rows) == 0:
            continue
        arr = arr[max(rows[0] - 8, 0): rows[-1] + 12, max(cols[0] - 8, 0): cols[-1] + 12]
        Image.fromarray(arr).save(outdir / f"q{a['num']}.png", optimize=True)
        imgs[a["num"]] = f"q/q{a['num']}.png"
        texts[a["num"]] = " ".join(txt)
    return imgs, texts

# ---------------------------------------------------------------- answer key
TYPES = {"MCQ", "MSQ", "NAT"}

def parse_key(path):
    rows = {}
    with pdfplumber.open(path) as pdf:
        for p in pdf.pages:
            for line in (p.extract_text() or "").splitlines():
                toks = line.replace("\u2013", "-").split()
                ti = next((i for i, t in enumerate(toks) if t.upper() in TYPES), None)
                if ti is None or ti == 0:
                    continue
                # first number on the row is the question number (a "Session" column may follow it)
                q = next((int(t.rstrip('.')) for t in toks[:ti] if t.rstrip('.').isdigit() and 0 < int(t.rstrip('.')) <= 200), None)
                if q is None or ti + 1 >= len(toks):
                    continue
                typ = toks[ti].upper()
                sect = toks[ti + 1].upper()
                rest = toks[ti + 2:]
                marks = None
                if rest and re.fullmatch(r"[12](\.0+)?", rest[-1]):
                    marks = int(float(rest[-1])); rest = rest[:-1]
                ks = " ".join(rest)
                item = dict(t=typ, sec="GA" if sect.startswith("GA") else "CS", m=marks)
                if re.search(r"MTA|marks? to all", ks, re.I):
                    item["mta"] = True; item["k"] = None
                elif typ == "NAT":
                    nums = re.findall(r"-?\d+(?:\.\d+)?", ks)
                    if not nums:
                        continue
                    lo, hi = float(nums[0]), float(nums[1] if len(nums) > 1 else nums[0])
                    item["k"] = [min(lo, hi), max(lo, hi)]
                else:
                    letters = re.findall(r"\b([A-D])\b", re.sub(r"[;,/&]", " ", ks.upper()))
                    if not letters:
                        continue
                    item["k"] = sorted(set(letters))
                rows[q] = item
    return rows

def default_marks(n, total):
    # 65-question pattern: GA 1-5 (1), 6-10 (2), CS 11-35 (1), 36-65 (2)
    if total == 65 and n <= 10:
        return 1 if n <= 5 else 2
    if total == 65:
        return 1 if n <= 35 else 2
    return 1

# ---------------------------------------------------------------- subjects
SUBJECTS = {
    "EM": ["eigen", "matrix", "matrices", "determinant", "rank of", "probability", "random variable", "expected value",
           "variance", "density function", "integral", "∫", "derivative", "differentiable", "lim", "poisson",
           "binomial", "system of linear", "linear equations", "maxima", "minima", "uniformly distributed", "mean"],
    "DM": ["group", "lattice", "relation r", "reflexive", "symmetric", "transitive", "bijective", "injective",
           "surjective", "one-to-one", "onto", "predicate", "proposition", "tautology", "∀", "∃", "pigeonhole",
           "poset", "partial order", "generating function", "number of ways", "combinations", "permutations",
           "planar", "chromatic", "euler", "hamiltonian", "isomorphic", "set of all", "first order logic"],
    "DL": ["boolean", "flip-flop", "flip flop", "flipflop", "k-map", "minterm", "maxterm", "sum-of-product",
           "sum of products", "multiplexer", "mux", "complement representation", "2's complement", "adder",
           "sequential circuit", "decoder", "finite state machine", "state transition table", "d flip", "nand", "xor", "ieee 754", "floating point", "counter", "logic circuit"],
    "COA": ["cache", "pipeline", "pipelined", "instruction", "register", "dma", "interrupt", "addressing mode",
            "memory hierarchy", "data path", "datapath", "cpi", "clock cycle", "main memory", "hit ratio", "processor"],
    "OS": ["process", "page fault", "paging", "semaphore", "deadlock", "scheduling", "thread", "page replacement",
           "disk", "file system", "tlb", "banker", "critical section", "i/o queue", "inode", "round robin",
           "virtual memory", "logical address", "fork(", "mutual exclusion"],
    "CN": ["tcp", "udp", "ip address", "router", "packet", "subnet", "osi", "ethernet", "csma", "sliding window",
           "bandwidth", "propagation", "crc", "dns", "http", "mac address", "network", "go-back", "selective repeat",
           "ipv4", "fragment", "cidr", "routing", "hamming"],
    "DBMS": ["relational schema", "relation schema", "functional dependenc", "normal form", "bcnf", "3nf", "sql",
             "select ", "transaction", "serializab", "b+ tree", "b+-tree", "b + tree", "relational algebra", "tuple",
             "primary key", "candidate key", "relations", "sports league", "foreign key", "join", "er diagram", "database"],
    "TOC": ["regular language", "context-free", "context free", "dfa", "nfa", "automat", "turing", "decidab",
            "pumping", "recursively enumerable", "finite automaton", "accepted by", "regular expression", "pushdown", "pda", "language l"],
    "CD": ["parser", "parsing", "lr(", "ll(", "slr", "lalr", "first and follow", "symbol table", "three-address",
           "3-address", "three address", "basic block", "compiler", "syntax directed", "syntax-directed", "lexical",
           "code optimization", "live variable", "activation record", "intermediate code"],
    "PDS": ["#include", "printf", "int main", "linked list", "stack", "queue", "binary search tree", "bst", "heap",
            "hash", "array", "pointer", "struct", "recursi", "binary tree", "avl", "inorder", "preorder", "postorder"],
    "ALGO": ["time complexity", "θ(", "theta", "o(n", "recurrence", "t(n)", "sorting", "quicksort", "quick sort",
             "merge sort", "dijkstra", "spanning tree", "shortest path", "dynamic programming", "greedy", "bfs",
             "dfs", "graph", "algorithm", "asymptotic", "worst case", "worst-case", "comparisons", "swap", "pseudocode"],
}

def guess_subject(text):
    t = unicodedata.normalize("NFKC", text or "").lower()
    score = {s: sum(t.count(k) for k in kws) for s, kws in SUBJECTS.items()}
    best = max(score, key=score.get)
    return best if score[best] > 0 else "OTHER"

# ---------------------------------------------------------------- build one paper
def build(entry, force=False, overrides=None):
    pid = entry["id"]
    out = PAPERS / pid
    if out.exists() and (out / "paper.json").exists() and not force:
        return json.loads((out / "paper.json").read_text()), "exists"
    qp = fetch(entry["paper"], f"{pid}-paper.pdf")
    key = None
    warnings = []
    if entry.get("key"):
        try:
            key = parse_key(fetch(entry["key"], f"{pid}-key.pdf"))
        except Exception as e:
            warnings.append(f"answer key could not be read: {e}")
    if out.exists():
        shutil.rmtree(out)
    (out / "q").mkdir(parents=True)
    with pdfplumber.open(qp) as pdf:
        top, bottom = content_band(pdf)
        anchors = find_anchors(pdf, top, bottom)
        imgs, texts = crop_questions(pdf, anchors, top, bottom, out / "q")
    if not imgs:
        shutil.rmtree(out)
        raise RuntimeError("no questions found (the PDF may be scanned images without text)")
    nums = sorted(imgs)
    total = max(nums[-1], len(key or {}))
    if key and len(key) < len(nums) * 0.8:
        warnings.append(f"answer key has only {len(key)} rows for {len(nums)} questions; paper left unscored")
        key = None
    if key:
        missing = [n for n in key if n not in imgs]
        if missing:
            warnings.append(f"questions in key but not found in paper: {missing}")
    ov = (overrides or {}).get(pid, {})
    questions = []
    for n in nums:
        k = (key or {}).get(n)
        sec = k["sec"] if k else ("GA" if total == 65 and n <= 10 else "CS")
        subj = "GA" if sec == "GA" else ov.get(str(n)) or guess_subject(texts.get(n))
        q = dict(n=n, img=imgs[n], sec=sec, subj=subj,
                 t=(k or {}).get("t") or "MCQ",
                 m=(k or {}).get("m") or default_marks(n, total))
        if k:
            q["k"] = k.get("k")
            if k.get("mta"):
                q["mta"] = True
        questions.append(q)
    scored = bool(key)
    paper = dict(id=pid, title=entry["title"], year=entry["year"], minutes=entry.get("minutes", 180),
                 scored=scored, total=sum(q["m"] for q in questions), questions=questions, warnings=warnings,
                 source=entry["paper"])
    (out / "paper.json").write_text(json.dumps(paper, ensure_ascii=False, indent=0))
    return paper, "built"

def write_index():
    items = []
    for d in sorted(PAPERS.iterdir()) if PAPERS.exists() else []:
        f = d / "paper.json"
        if f.exists():
            p = json.loads(f.read_text())
            items.append(dict(id=p["id"], title=p["title"], year=p["year"], count=len(p["questions"]),
                              scored=p["scored"], total=p["total"], minutes=p["minutes"], warnings=len(p["warnings"])))
    items.sort(key=lambda x: (-x["year"], x["id"]))
    (PAPERS / "index.json").write_text(json.dumps(items, ensure_ascii=False, indent=1))
    return items

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", nargs="*", help="ids from sources.json to build")
    ap.add_argument("--force", action="store_true", help="rebuild even if already built")
    ap.add_argument("--add", action="store_true", help="add one paper from --qp/--key and save it to sources.json")
    ap.add_argument("--id"); ap.add_argument("--title"); ap.add_argument("--year", type=int)
    ap.add_argument("--qp"); ap.add_argument("--key")
    ap.add_argument("--strict", action="store_true", help="exit with an error if any paper fails")
    a = ap.parse_args()

    tools = Path(__file__).resolve().parent
    srcf = tools / "sources.json"
    sources = json.loads(srcf.read_text())
    ovf = tools / "subject_overrides.json"
    overrides = json.loads(ovf.read_text()) if ovf.exists() else {}

    if a.add:
        if not (a.id and a.qp):
            ap.error("--add needs --id and --qp (and ideally --key, --title, --year)")
        e = dict(id=a.id, title=a.title or a.id, year=a.year or 0, paper=a.qp, key=a.key)
        sources = [s for s in sources if s["id"] != a.id] + [e]
        if re.match(r"https?://", a.qp):
            srcf.write_text(json.dumps(sources, indent=1))
        todo, a.force = [e], True
    else:
        todo = [s for s in sources if not a.only or s["id"] in a.only]

    PAPERS.mkdir(exist_ok=True)
    ok, failed = [], []
    for e in todo:
        try:
            p, how = build(e, a.force, overrides)
            msg = f"{e['id']}: {how}, {len(p['questions'])} questions, {'scored' if p['scored'] else 'UNSCORED'}"
            for w in p["warnings"]:
                msg += f"\n      warning: {w}"
            print("  ok  " + msg); ok.append(e["id"])
        except Exception as ex:
            print(f"  FAIL {e['id']}: {ex}"); failed.append(e["id"])
    items = write_index()
    print(f"\n{len(ok)} built/kept, {len(failed)} failed. papers/index.json lists {len(items)} papers.")
    if failed:
        print("Failed: " + ", ".join(failed))
    if a.strict and failed:
        sys.exit(1)

if __name__ == "__main__":
    main()
