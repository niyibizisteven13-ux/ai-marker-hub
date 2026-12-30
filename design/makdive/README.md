# Makdive design prototype

A single-file, working prototype of the Makdive lecturer app and public site: open `index.html` in a browser (no build, no server). It is the visual reference for the real app. All data in it, including the sample script, is made up and labelled as sample data; nothing in it talks to a server.

## What it shows

Public: homepage, login. App: dashboard, examinations, new examination (details, questions and marks, papers), one examination with its marking scheme, marking batch, marked papers, the **marked paper viewer**, results, students, analytics, settings, integrations (ChatGPT), and a More menu on phones. Light and dark mode follow the device.

## The marked paper viewer (the part to get exactly right)

- The scanned page fills the screen; a floating toolbar switches Original, Marked and Compare and zooms.
- Tap a tick, cross or mark: a card opens beside the paper (a bottom sheet on a phone) to change the mark and the feedback. The handwriting is never covered.
- Every annotation position is a fraction of the page (0 to 1), as in the real marking engine (`server/services/exams/layout.ts`), so marks stay beside the answer at any zoom.
- The total is added by the system from the question marks. Only "Approve" makes a result approved. Uncertain answers are flagged, never placed by guessing.

## Tokens

| | Light | Dark |
|---|---|---|
| Background | `#f5f5f7` | `#000000` |
| Card | `#ffffff` | `#1c1c1e` |
| Text | `#1d1d1f` | `#f5f5f7` |
| Secondary text | `#6e6e73` | `#98989d` |
| Accent (green, for actions only) | `#10a37f` | `#19c39a` |
| Amber (needs checking) | `#a85f00` | `#ffb340` |
| Red (failed, wrong) | `#d93025` | `#ff6961` |

Radius 20 (cards), 12 (controls), 999 (pills). Type: the system font first (San Francisco on Apple devices), then Inter; page titles 34 px bold on a phone, tight tracking. Touch targets 44 px or more. Status is a small dot plus plain text; colour is kept for what a person can act on. Logo: black M whose middle stroke dives, mark only or with the lower-case wordmark.

## Not designed yet

Separate Features, How it works, ChatGPT, Security and Contact pages (they are sections on the homepage), Register, first-time setup. The pricing figures are the current plans from `docs/PLANS_LIMITS_MEMORY.md`; the wording on security must be checked against what the system really does before it is public.
