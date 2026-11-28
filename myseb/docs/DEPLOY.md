# Deploying MySEB

## Easiest: inside the existing bwenge server (nothing new to set up)
If `MYSEB_URL` is **not** set, bwenge runs MySEB itself under `https://<your site>/myseb`, in the same process and the same PostgreSQL database (its own tables). Secrets are derived from `JWT_SECRET`, so there is nothing to configure: deploy, open the live room, get a code. Set `APP_URL` to your public address if you can. Build the apps with `apiBase` = `https://<your site>/myseb`. Set `MYSEB_EMBED=0` to turn this off.
MySEB runs as its own process on the same machine (its own CPU core and event loop), and `/myseb` is passed through to it, so a crowd of students cannot slow the website. If it crashes it restarts by itself.
Measured with `node myseb/scripts/loadtest.mjs <url> <teacherKey> <students>` on a 4-core test machine that also ran the load generator, with students sending heartbeats and a lecturer watching the room: 2,000 students: heartbeat p95 6 ms, 4,000: p95 12 ms, 8,000: p95 262 ms and the site page p95 120 ms, zero errors in all. That does not include live camera pictures or video set-up, so plan for about 2,000 at once on one machine until you have run the test on your own server.
This suits a school or a few thousand students at a time. Live video for many students is better on its own machine (below), which also needs TURN for students behind strict networks.

## Separate server (bigger exams, live video)

One small server (2 vCPU, 2 GB RAM is plenty for a few thousand students) with Docker.

```bash
cd myseb/deploy && cp .env.example .env     # fill it in (random values; keep the file private)
docker compose --env-file .env up -d        # MySEB + PostgreSQL + HTTPS (Caddy) + TURN (coturn)
curl https://$MYSEB_DOMAIN/readyz           # {"ok":true}
```
DNS: point `MYSEB_DOMAIN` at the server. Open ports 80, 443, 3478 (TCP and UDP) and 49160-49200 (UDP).

## Connect bwenge
In bwenge's environment: `MYSEB_URL=https://<MYSEB_DOMAIN>`, `MYSEB_SERVICE_KEY=<TEACHER_KEY>`, `APP_URL=https://www.bwenge.space`,
`MYSEB_TURN_URLS=turn:<MYSEB_DOMAIN>:3478`, `MYSEB_TURN_SECRET=<TURN_SECRET>`, and the `MYSEB_DL_*` download links.
Build the apps pointing at `https://<MYSEB_DOMAIN>` (desktop `config.json` `apiBase`, phone `--dart-define=MYSEB_API=...`) and remove `usesCleartextTraffic` from the Android manifest.

## Run it
| What | How |
|---|---|
| Is it up? | `GET /healthz` (alive), `GET /readyz` (alive and the database answers) |
| Numbers | `GET /metrics` with `Authorization: Bearer <TEACHER_KEY>` (Prometheus text: students by status, live memory, uptime) |
| Backups | `docker compose exec db pg_dump -U myseb myseb > myseb-$(date +%F).sql` daily; keep 14. Restore with `psql`. Live pictures and video set-up are memory-only and are not backed up by design |
| Upgrade | `git pull && docker compose build && docker compose up -d`. Tables update themselves on start, safely even if two servers start together. A stop lets requests finish, then exits within seconds |
| Privacy | Finished students, their violation logs and old exams are deleted after `RETENTION_DAYS` (default 90). Set it to what your school's policy says |
| Secrets | `PEPPER` must never change once students have joined (it signs the stored hashes). Rotate `TEACHER_KEY` by changing it here and in bwenge together |
| More than one server | Not yet: live-room pictures and video set-up live in one server's memory. Run one MySEB server (tested to 3,000 simultaneous students on one 4-core machine) |

The compose file passes `docker compose config`. The image itself was not built or run in the build environment (no Docker daemon): do a first start on a test machine.

## Getting the apps to students
Actions tab → **Build MySEB apps** → Run workflow (the address defaults to `https://bwenge.space/myseb`). It builds the Windows installer, macOS dmg, Linux AppImage and Android APK, and attaches them to the run. Push a tag such as `myseb-v1.0.0` to also publish them as a GitHub Release.
Then set `MYSEB_DL_PAGE` (a https link to where students download, for example the release page) so the code page shows a **Download MySEB** button.
The Windows and Mac installers are not code-signed, so Windows SmartScreen and macOS Gatekeeper warn students once ("More info → Run anyway"). Signing needs a paid certificate. The Android APK is sideloaded (students allow "install from this source"); the Play Store needs a developer account.

## Showing the student's screen and face in the live room
In the live room, **Show** chooses Face, Screen, or Face and screen; **If a student leaves** chooses Only record it, Pause them, **Pause, then end the second time** (recommended), or End their test at once. A student who leaves appears at the top with a beep and an **End their test now** button.
- **Laptop app:** shares the whole main screen without a picker, so a student cannot pick a smaller window. While the screen is shared, the "screenshots show black" protection is lifted so the lecturer sees the exam instead of a black rectangle.
- **Phone app:** the phone's in-app browser cannot share its screen, so a phone student shows their camera instead and is never penalised for it. Real screen capture on Android needs native code (MediaProjection) and is not built yet.
- Screen setup and reconnection lock the questions. Students may retry the picker and resume after sharing their entire screen. The live room shows the latest interruption. Pictures of the screen stay in memory for about 3 minutes and are never saved.

## How many students can be live at once (measured)
`node myseb/scripts/loadtest-live.mjs <appUrl> <directUrl> <teacherKey> <students>` simulates a live class: every student sends heartbeats and status reports, holds a "wait for the lecturer" connection, and lecturers watch the instant stream. Measured on one 4-core machine that ALSO ran PostgreSQL and the test tool itself (so a real server with its own database does better):

| Students live at once | A rule broken reaches the lecturer | Heartbeat (typical / slowest 5%) | Errors | Memory |
|---|---|---|---|---|
| 500 | 0.08 s | 4 ms / 11 ms | 0 | 170 MB |
| 2,000 | 0.13 s | 6 ms / 45 ms | 0 | 480 MB |
| 3,000 | 0.13 s (slowest 0.23 s) | 18 ms / 60 ms | 0 | 340 MB |
| 5,100 | 0.15-0.2 s (slowest 1-3 s) | 70 ms / 300 ms (worst 3.8 s) | under 0.5% | 480 MB |

Plan for about **3,000 students live at once on one machine**; 5,000 works but is at the edge (non-urgent updates take seconds). Beyond that, give MySEB its own machine and database (`MYSEB_URL`).
The video itself does not go through the server (it goes from the student's computer to the lecturer's browser), so the lecturer's computer and internet line limit how many are *moving* at once (12 / 24 / 48 in the room's settings); all other students show a small picture.

**What keeps the server from crashing under load**
- Pictures are only uploaded by the students a lecturer is looking at (about 60 at a time), not by everyone; and a memory cap (`MYSEB_MAX_PICTURE_MB`, default 400) skips pictures before memory runs out.
- Heartbeats are written to the database in one batch every 2 s; the live room list is built once and shared; the report rhythm slows in big rooms (5 s, 8 s, 12 s, 20 s).
- Limits answer "busy, try again" instead of piling up: `MYSEB_MAX_INFLIGHT` (requests at once, 1500), `MYSEB_MAX_HELD` (waiting students per bwenge, 6000), `MYSEB_MAX_WAITERS` (8000), `MYSEB_MAX_STREAMS` (live rooms, 300), `MYSEB_MAX_ROOM_STREAMS` (per test, 12), `MYSEB_DB_POOL` (database connections, 30).
- The MySEB process asks the system for the most open connections it may have, restarts by itself if it ever stops, and never gives up restarting.
- `GET /myseb/_status` (no key) shows whether it runs; `GET /metrics` (teacher key) shows students, waiting connections, pictures, live rooms, database queue and event-loop delay.

## Browser mode and the Chrome extension (lighter security)
- **Browsers** (live room → Settings → Browsers): lets students without the app take the test in their browser, including iPhones. It watches and reports but cannot lock the device (see `IOS.md`). It needs MySEB on the same site as bwenge (the built-in setup), because the sign-in is a secure cookie shared with the exam page.
- **Chrome extension** (laptops): `MySEB-extension.zip` is built with the apps and shown on the download page. It gives a lock-like experience inside Chrome (full screen, blocked shortcuts, leaving the tab reported, a heartbeat) but still cannot stop other programs. Students install it from `chrome://extensions` (turn on Developer mode, *Load unpacked*, choose the unzipped folder) or you publish it to the Chrome Web Store (one-time US$5 fee) or push it to school computers with a Chrome policy. Its default server address is `https://bwenge.space/myseb`.

## The link for students (one link for every device)
The live room shows **Link for students** next to the code (`https://<your site>/myseb/join/<code>`, also the QR code), with **Copy link** and **Share on WhatsApp**. A student opens it, writes their name once, and:
- **Laptop (Windows, Mac) or Android phone:** MySEB opens with the code and name filled in and starts the test. If MySEB is not installed, it downloads at once (the page waits about 2.5 s for the app to open; once a device has opened MySEB it never downloads by surprise).
- **iPhone or iPad:** the test starts in the browser and goes straight to the quiz (needs **Settings → Browsers** in the live room; the panel has a one-click button for it).
- **Anyone:** "Use my browser instead" starts it in the browser, if browsers are allowed.
The link holds only the 6-digit code, expires with the code (12 hours) or when the test ends, and contains no secret. The apps take only the code and name from a link (never a server address). Linux AppImage does not register the `myseb://` link by itself; students there can type the code.
