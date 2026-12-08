# 3D Lab (`/lab`)

Interactive 3D lessons. A scene is **data** (`shared/labScene.ts`), never code: the AI or a person writes it, the browser draws it.

- Built-in lessons: heart (a 6 s cardiac cycle with flows timed to the contractions), solar system, water molecule, house.
- Animation is a pure function of time, so scrubbing, slow motion and video recording agree.
- **Make with AI** (`POST /api/lab/scene`): validated with `parseScene`, retried once with the errors. With "search the web first" it uses the existing search service (`SEARXNG_URL`, `BRAVE_SEARCH_API_KEY` or `TAVILY_API_KEY`); the https links come back as `sources`, set by the server. Without a provider it says so and uses model knowledge.
- **Photos**: uploaded in the browser, shown as a picture part or a 360° background, referenced by id only. A scene can never contain a web address; the server drops photo ids the person did not upload.
- **Draw** over the view (pen, colours, eraser, undo/redo); drawings are part of recorded video.
- **Record**: composites view + drawing + caption bar + optional camera bubble + the person's microphone into MP4 (WebM where the browser cannot write MP4).
- **VR**: WebXR headset session with a floating caption panel; phones get a side-by-side cardboard view. Not tested on a real headset.

Not built: voice cloning (consent and misuse risk). The browser read-aloud voice cannot be captured into a recording; record your own voice instead.

QA: `node scripts/qa/lab/mock-server.mjs`, `npx vite --port 5199 --host 127.0.0.1`, then `node scripts/qa/lab/lab-qa.cjs`.
