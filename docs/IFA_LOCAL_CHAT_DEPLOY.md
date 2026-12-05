# IFA private chat deployment
> **Status note (2026-12-05).** The model and alias below describe the first pilot. The production model is reported (by the operator; not verifiable from this repository) to be AfriqueQwen3.5-4B (Q4_K_M, GGUF), served as alias `ifa-afrique-4b` by `ifa-afrique.service` on loopback port 18080 (one slot, 4,096 context). The application only accepts aliases matching `ifa-afrique-4b` (see `isIfaModel` in `server/services/ai/router/ifaPolicy.ts`); set `IFA_LOCAL_MODEL_ID=ifa-afrique-4b`. Where this page says Qwen2.5-1.5B or `ifa-mini-qwen-baseline`, treat it as historical. Figures here have not been re-measured on the 4B model; see `docs/IFA_PERFORMANCE.md` for what has been measured.

Routes: /IFA (or /ifa) for administrator-only daily chat, /ifa/studio for training. Uses the platform's existing authentication. The local model is the original Qwen2.5-1.5B GGUF baseline, not a trained IFA checkpoint. The production chat includes a compact IFA identity prompt and bounded recent chat; full IFA Brain retrieval from the separate model repository is not yet ported.

1. Verify CI (typecheck, tests, production build) before deployment. Use the existing manual Deploy workflow with the reviewed commit/ref. Deploy when no batch jobs are running.
2. On the Codespace keep llama-server listening on 127.0.0.1:8080, with context 4096 (or 2048 on memory pressure), one slot. Do not forward port 8080 publicly.
3. Using an already authorized SSH account on the VPS, initiate a reverse tunnel from Codespaces. Substitute your real SSH user and server, use the verified SSH host key, never commit private keys:
   
       ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -R 127.0.0.1:18080:127.0.0.1:8080 USER@VPS_HOST

   Verify on the VPS that the remote listener is only loopback (ss -ltn), and curl http://127.0.0.1:18080/health. If the VPS disallows remote forwarding, use a dedicated restricted SSH account configured by the server administrator. Do not enable GatewayPorts or public listener access.
4. Set IFA_LOCAL_CHAT_ENABLED=1 in the production app environment, then reload using the existing PM2 deployment procedure. Confirm /api/ifa/local/status as an administrator and test a chat at https://bwenge.space/IFA. Anonymous/non-admin requests must be denied.
5. This is a private pilot, with one generation at a time. Codespaces must stay running; if it stops or the tunnel drops, IFA reports offline and does not fall back to a third-party provider. No model weights are copied to the VPS. For continuous operation use a dedicated always-on inference machine after evaluating capacity. No production deployment or SSH connection is performed by this repository change alone.

## Persistent zero-additional-server-cost option (conditional)
The existing VPS may be able to host the small CPU-quantized model. This changes the earlier no-weights-on-VPS plan, so run the read-only capacity check first. Do not co-host if the check fails or production latency worsens. It is an estimate, not an availability guarantee. Colab stays for training only. Google Drive is checkpoint storage, not an inference service.

    bash scripts/ifa/runtime/preflight.sh

On a suitable Linux systemd VPS, install a reviewed/pinned llama.cpp CPU build and its required shared libraries under root-owned /opt/ifa/llama (binary at bin/llama-server). Place the original licensed Qwen2.5-1.5B-Instruct Q4_K_M GGUF in root-owned /opt/ifa/models/active.gguf; validate the file checksum against the trusted source before installation. Do not commit binaries, credentials or weights. Directory permissions should be 0755 and model permissions 0644; keep the runtime files inaccessible for writes by the service. No training runs on the VPS. The installer does not download arbitrary binaries, provision a server, change firewall rules, or enable the website flag.

    sudo bash scripts/ifa/runtime/install-service.sh --install
    sudo systemctl status ifa-inference --no-pager
    curl -fsS http://127.0.0.1:18080/health
    curl -fsS http://127.0.0.1:18080/v1/models

This service starts on boot, restarts on crashes within systemd limits, binds only loopback, uses 2 CPU threads and a 2048-token window and has memory/CPU limits. After checking production load, set IFA_LOCAL_CHAT_ENABLED=1 and IFA_LOCAL_MODEL_ID=ifa-mini-qwen-baseline in the production app's actual environment, reload the app, and test authenticated chat. The API checks the expected alias, not a cryptographic weight fingerprint; only deploy reviewed files. It does not claim an adapter is trained. For later trained release, add an approved artifact registry/fingerprint and rollback mechanism before changing the alias or model file.

The temporary SSH alternative must also start llama-server with --alias ifa-mini-qwen-baseline after this update. Stop either the tunnel or service before using the other because both target port 18080. If resource usage is unacceptable: sudo systemctl disable --now ifa-inference, then turn off IFA_LOCAL_CHAT_ENABLED and reload the app. Do not use free Colab as permanent hosting. Keep port 18080 private.

## Streaming chat
The /IFA workspace now uses POST /api/ifa/local/stream. It forwards real llama.cpp deltas using SSE with proxy buffering disabled, supports stop/cancellation, and removes the 1,400-byte input and 128/256-token reply caps from this active UI path. The older JSON route is retained for compatibility. The model's configured context and default generation settings remain authoritative; a 256 KiB transport guard, one active generation and a ten-minute safety deadline protect the shared server. Start a new chat or split oversized input if necessary. Test with an authenticated admin session after deploy. In the temporary tunnel mode start the downloaded model with --alias ifa-mini-qwen-baseline on local port 8080, then forward it privately to VPS port 18080. Set IFA_LOCAL_CHAT_ENABLED=1 in the actual production environment only after the worker health and model alias are verified. This commit does not install the model, enable the VPS flag or deploy the website.
