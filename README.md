# GATE Mock System

Practise GATE CSE previous-year papers as full-length, timed mock tests in an exam-style console, or drill questions subject by subject.

![Static site](https://img.shields.io/badge/site-static%20HTML%2FCSS%2FJS-blue)
![Deploy](https://img.shields.io/badge/deploy-Vercel-black)
![Builder](https://img.shields.io/badge/builder-Python%203.12-yellow)

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Deploy on Vercel](#deploy-on-vercel)
- [Run locally](#run-locally)
- [Add a paper](#add-a-paper)
- [How the builder works](#how-the-builder-works)
- [Known limits](#known-limits)
- [Project structure](#project-structure)
- [Credits](#credits)

---

## Features

| Area | What you get |
| --- | --- |
| **Mock test** | 3-hour timer, question palette (answered / not answered / marked for review), virtual scientific calculator |
| **Question types** | MCQ, MSQ and NAT |
| **Scoring** | Official answer key, including negative marking for MCQs |
| **Results** | Score by subject (weakest first) and a full answer review |
| **Practise by subject** | Every question from every paper, grouped by subject, checked one at a time |
| **Saved progress** | Stored in the browser (`localStorage`), so a refresh doesn't lose an attempt |

## Tech stack

- **Site:** plain HTML, CSS and JavaScript. No framework and no build step.
- **Paper builder:** Python (`pdfplumber`, `Pillow`, `numpy`) turns the question-paper PDFs into question images and JSON.
- **Hosting:** Vercel, as static files.
- **CI:** a GitHub Actions workflow builds new papers and commits them to the repo.

---

## Deploy on Vercel

All Vercel settings live in [`vercel.json`](vercel.json), so the dashboard defaults don't matter. Its build command copies `index.html`, `style.css`, `app.js` and `papers/` into `public/`, and Vercel serves only that folder. It also sets the caching and security headers. [`.vercelignore`](.vercelignore) keeps `tools/` and `.github/` out of the upload.

### 1. Allow the workflow to commit

In the GitHub repo, open **Settings → Actions → General → Workflow permissions** and select **Read and write permissions**.

### 2. Import the project into Vercel

1. In Vercel, choose **Add New → Project** and import this repo.
2. Keep **Root Directory** as `./` (the repo root).
3. Click **Deploy**. The framework, build and output settings come from `vercel.json`.

### 3. Build the papers

The **Build papers** workflow downloads every paper listed in [`tools/sources.json`](tools/sources.json), builds it into `papers/` and commits the result. Vercel deploys that commit automatically.

It runs:

- on any push to `main` that changes `tools/`
- by hand, from **Actions → Build papers → Run workflow** (tick **force** to rebuild everything)

> [!NOTE]
> GATE CS 2025 Set 1 is already built, so the site works before the workflow has run. The first full build takes a few minutes.

### Deploy from your machine (optional)

```bash
npm i -g vercel
python tools/build_papers.py   # build the papers first; only what's in papers/ is deployed
vercel --prod
```

---

## Run locally

```bash
pip install -r tools/requirements.txt
python tools/build_papers.py      # download and build everything in tools/sources.json
python -m http.server 8000        # then open http://localhost:8000
```

> [!IMPORTANT]
> Opening `index.html` straight from disk doesn't work, because browsers block `fetch()` on `file://`. Use a local server.

---

## Add a paper

From a URL or a local file:

```bash
python tools/build_papers.py --add \
  --id cs-2026-s1 \
  --title "GATE CS 2026 · Set 1" \
  --year 2026 \
  --qp  https://example.com/CS1-paper.pdf \
  --key https://example.com/CS1-key.pdf
```

A paper added from URLs is also saved to `tools/sources.json`.

| Command | What it does |
| --- | --- |
| `python tools/build_papers.py` | Build every paper that isn't built yet |
| `python tools/build_papers.py --only cs-2024-s1 cs-2023` | Build only the named papers |
| `python tools/build_papers.py --force` | Rebuild every paper |

---

## How the builder works

[`tools/build_papers.py`](tools/build_papers.py) does the following for each paper:

1. **Strips page chrome:** finds the header and footer that repeat on every page and ignores them.
2. **Crops questions:** finds each question label (`Q.1`, `Q. 1`, …) and crops everything up to the next one, across page breaks, into `papers/<id>/q/qN.png`.
3. **Reads the key:** parses the answer-key rows (`Q.No · Type · Section · Key/Range · Marks`), including MCQ, MSQ, NAT ranges and "marks to all".
4. **Tags subjects:** guesses each question's subject from keywords.
5. **Writes output:** `papers/<id>/paper.json` and `papers/index.json`.

### Fixing subjects

Keyword matching misfiles a few questions. Correct them in [`tools/subject_overrides.json`](tools/subject_overrides.json):

```json
{
  "cs-2024-s1": { "23": "OS", "41": "ALGO" }
}
```

Subject codes: `GA` `EM` `DM` `DL` `COA` `PDS` `ALGO` `TOC` `CD` `OS` `DBMS` `CN`

---

## Known limits

- **Tested on one paper.** The builder was tested end to end on GATE CS 2025 Set 1: all 65 questions were cropped and the key matched exactly. Other years use different layouts, so check the build log. A paper that can't be read is listed under **Failed** and skipped, and the rest still build.
- **Unreadable keys.** If a key can't be read, the paper still builds but stays **unscored**. The 2011–2013 keys, for example, list answers per paper code (A/B/C/D).
- **Old papers.** Papers from 2010 and earlier have no keys in the list. Many are scanned images without text, so they may fail to build.

---

## Project structure

```text
.
├── index.html                       # app shell
├── style.css                        # styles
├── app.js                           # app logic: exam, results, practice
├── papers/
│   ├── index.json                   # list of built papers
│   └── <id>/
│       ├── paper.json               # questions, types, marks, answer key
│       └── q/qN.png                 # question images
├── tools/
│   ├── build_papers.py              # PDF → paper builder
│   ├── sources.json                 # paper and key URLs to build
│   ├── subject_overrides.json       # manual subject fixes
│   └── requirements.txt             # Python dependencies
├── .github/workflows/
│   └── build-and-deploy.yml         # builds papers/ on GitHub
├── vercel.json                      # Vercel build, output and headers
└── .vercelignore                    # files kept out of the deployment
```

---

## Credits

Question papers and answer keys are published by the GATE organising institutes. The download links in `tools/sources.json` point to copies hosted on GeeksforGeeks.
