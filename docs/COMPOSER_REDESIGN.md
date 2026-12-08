# Chat composer redesign

Scope: the chat composer, the conversation scrolling and the answer actions in `src/components/CreateStudio.tsx`, `ChatMessage.tsx` and `composerState.ts`. Cloud API routing, auth, credits, plans, history and the other products are untouched. The local IFA model stays blocked.

## What changed

- **Composer**: max width 768px (`max-w-3xl`), 28px radius, one border, no blur or shadow, the same width in every state (no layout jump). Full width minus 12px margins on phones.
- **Placement**: before the first message the greeting and composer are one group centred in the *conversation pane* (not the window), so opening or closing the sidebar re-centres it. After the first message the composer moves to the bottom with a short transition (disabled for reduced motion). Sizes come from a `ResizeObserver` on the pane, composer and greeting.
- **No overlap**: the conversation's bottom padding is the measured composer height, so the last answer is never covered, including when the textarea grows.
- **States** (`composerState.ts`, a pure function with unit tests): empty, focused, typing, attached, uploading, recording, waiting, streaming, error, offline. One primary button: **stop** while generating, **send** when there is text or a file, **dictation microphone** when empty. A draft typed during generation is kept; Enter does not send a second message; when generation ends the button becomes send again.
- **Offline**: a notice in the composer and send disabled; the draft is kept. Messages are *not* queued for later.
- **Stop**: the partial answer is kept as a normal message with its action row (it used to be replaced by a "Stopped" card). The request is aborted with `AbortController`.
- **Scrolling**: a wheel-up (or upward touch) gesture ends auto-follow immediately, and auto-follow never fights a person who is scrolling. A round arrow button appears when the latest content is out of view and returns to the bottom, resuming follow.
- **Answer actions**: copy, good, bad, read aloud (toggle, uses the browser's speech synthesis), regenerate (existing), share (system share sheet, or copy), more (report or correct). Native tooltips and a subtle hover scale.

## Tests

- `tests/composer_state.test.ts` (10): every state transition above, including offline, uploading, recording, error recovery and "never stuck in generating".
- `tests/composer_layout.test.ts` (6): source checks for width, radius, measuring, centring, the primary button rules, scroll rules, actions, and keeping the partial answer on stop.
- `scripts/qa/composer/composer-qa.cjs` with `mock-server.mjs`: a real Chromium run (Playwright) against the dev client and a mock API with an incremental SSE stream. 34 of 34 checks pass (`docs/pr/composer/browser-results.json`): width about 768px, centring, mic/send/stop swaps, input cleared at once, one request only during generation, stop closes the connection on the server, partial answer kept, scroll button and manual scroll respected, actions present, offline and failure recovery, and no horizontal overflow or composer overflow at 320, 375, 390, 768, 1024 and 1440 px. The same script on `main` before the change is `browser-results-before.json` (checks that need the new composer are skipped there; it failed "partial answer preserved" and "composer restored after stop", and had no Read aloud or Share).
- Screenshots (before and after, dark and light, desktop and phone): `docs/pr/composer/`.
- Full suite and production build: see the pull request.

Run the browser check: start `node scripts/qa/composer/mock-server.mjs` (port 3000), `npx vite --port 5199`, then `node scripts/qa/composer/composer-qa.cjs` (needs Playwright).

## Limitations (not done or not verified)

- **No conversational voice mode exists in Bwenge**, so the empty-state button is dictation (the existing microphone). I did not invent a voice mode.
- **Attachment menu** keeps its existing items (files and photos, camera, screenshot, folder, scan, pasted text). Web search, deep research and image creation are not menu items because they are not separate features the composer can switch on today; nothing unavailable is shown. Attachments are staged in the browser and uploaded with the message, so there is no per-file upload progress; folder packing shows "Packing folder…" and blocks sending.
- **Scrolling** keeps "stay at the bottom unless you scroll away". It does not reproduce ChatGPT's placement of the new message at the top of the viewport with reserved space.
- **Mobile keyboard** relies on the app's existing visual-viewport handling; it was not tested with a real on-screen keyboard (a headless browser has none).
- **Comparison with ChatGPT** was against the written specification only; I cannot open ChatGPT from here.
- The browser run used a mock API. The real backend's handling of a client abort was not tested here (the mock confirms the connection closes).
- Light theme was checked in screenshots at 390 and 1440 px, not through every state.
