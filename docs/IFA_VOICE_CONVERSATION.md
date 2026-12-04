# IFA Voice conversation setup (development)
The Playground Voice conversation card is an actual turn-based native inference UI, not a simulated assistant. The admin-only /api/ifa/voice/turn endpoint calls an operator-configured local Python script with a bounded JSON payload; there is no public Colab tunnel or external provider fallback.

On the dedicated inference host, install the IFA dependencies (PyTorch, tokenizers, transformers, soundfile, numpy, gradio, pillow and ffmpeg) and make the following environment variables available to the Bwenge server process:

- IFA_VOICE_SCRIPT: absolute path to Bwenge.IFA/scripts/studio_voice_turn.py from the companion PR.
- IFA_VOICE_PYTHON: optional Python executable in the provisioned environment.
- IFA_VOICE_ASR_CHECKPOINT: absolute path to a compatible native speech recognition best.pt.
- IFA_VOICE_TEXT_CHECKPOINT: absolute path to the exported native GPT-style model folder (safetensors and original tokenizer).
- IFA_VOICE_TTS_CHECKPOINT: absolute path to the two-speaker experimental TTS best.pt.

Copy selected, authorized checkpoints from persistent storage to the inference host. Do not use arbitrary uploaded weights or commit private recordings. Restart the host process after configuring the paths. The status endpoint checks configuration, not actual model quality or readiness. The first real turn is the integration test. This baseline reloads weights per turn, runs on CPU and supports one turn at a time. A persistent GPU service, streaming, interruption, automatic turn detection, and natural-sounding TTS are future improvements.

Test using unseen recordings; compare transcript, generated response, voice intelligibility and measured turn latency. Do not treat successful speech output as evidence of general intelligence. Conversation context is bounded to four preceding turns for the GPT-style model; no automatic training or server-side conversation retention is implemented by this feature.
