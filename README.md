# NET ScoreCheck — UGC NET December 2026 Score Calculator

A free, open, privacy-first UGC NET December 2026 score calculator for all subjects. **Everything runs 100% inside your browser** — nothing is uploaded to any server.

## Features
- **Dual Input Modes**: Drag-and-drop PDF upload for both NTA Answer Key & Candidate Response Sheet, or paste text directly.
- **Smart PDF + Cell-by-Cell OCR**: Uses `pdf.js` for selectable text and automatically falls back to `Tesseract.js` OCR on scanned pages (cropping each row's *Correct Option* cell separately for accuracy).
- **Strict Question ID Matching**: Matches strictly by Question ID (never by question number). First 50 responses = Paper 1 (`/100`), next 100 = Paper 2 (`/200`).
- **Multiple Options, Dropped & Flagged Review**: Supports multi-correct keys, Option IDs, `DROP`/`DROPPED` bonus (`+2`), and flags missing/duplicate/unreadable entries with dropdown pickers (never guesses).
- **Partial Score Detection**: Labels score as partial whenever fewer than 150 responses are read.
- **Interactive 3D Antigravity UI**: Floating OMR bubbles, books, and graduation caps powered by `Three.js` with mobile scaling and full `prefers-reduced-motion` support.
- **Downloadable PDF Report**: Export a full summary and Question ID table via `jsPDF`.

## Disclaimer
> **Unofficial estimate based on the answer key you uploaded.** Final scores depend on official NTA normalization and final answer keys.

## Hosting
- **Live (GitHub Pages)**: Static zero-build site using ES modules.
- **Netlify**: Includes `netlify.toml` (`publish = "."`, no build command needed).
