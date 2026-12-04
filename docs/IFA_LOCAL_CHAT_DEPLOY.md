# IFA private chat deployment
Routes: /IFA (or /ifa) for administrator-only daily chat, /ifa/studio for training. Uses the platform's existing authentication. The local model is the original Qwen2.5-1.5B GGUF baseline, not a trained IFA checkpoint. The production chat includes a compact IFA identity prompt and bounded recent chat; full IFA Brain retrieval from the separate model repository is not yet ported.

1. Verify CI (typecheck, tests, production build) before deployment. Use the existing manual Deploy workflow with the reviewed commit/ref. Deploy when no batch jobs are running.
2. On the Codespace keep llama-server listening on 127.0.0.1:8080, with context 4096 (or 2048 on memory pressure), one slot. Do not forward port 8080 publicly.
3. Using an already authorized SSH account on the VPS, initiate a reverse tunnel from Codespaces. Substitute your real SSH user and server, use the verified SSH host key, never commit private keys:
   
       ssh -NT -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -R 127.0.0.1:18080:127.0.0.1:8080 USER@VPS_HOST

   Verify on the VPS that the remote listener is only loopback (ss -ltn), and curl http://127.0.0.1:18080/health. If the VPS disallows remote forwarding, use a dedicated restricted SSH account configured by the server administrator. Do not enable GatewayPorts or public listener access.
4. Set IFA_LOCAL_CHAT_ENABLED=1 in the production app environment, then reload using the existing PM2 deployment procedure. Confirm /api/ifa/local/status as an administrator and test a chat at https://bwenge.space/IFA. Anonymous/non-admin requests must be denied.
5. This is a private pilot, with one generation at a time. Codespaces must stay running; if it stops or the tunnel drops, IFA reports offline and does not fall back to a third-party provider. No model weights are copied to the VPS. For continuous operation use a dedicated always-on inference machine after evaluating capacity. No production deployment or SSH connection is performed by this repository change alone.
