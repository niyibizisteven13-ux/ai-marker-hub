/**
 * Records the 3D view (plus drawing, a camera bubble, a caption bar and the person's own voice) into a video file.
 * It draws everything onto one canvas and records that. MP4 is used when the browser can write it, otherwise WebM.
 * The browser's read-aloud voice cannot be captured by any browser, so it is not in the file; a recorded voice is.
 */
export interface RecorderSources {
  view: HTMLCanvasElement;
  overlay?: HTMLCanvasElement | null;
  camera?: HTMLVideoElement | null;
  caption: () => { title: string; text: string } | null;
  watermark?: string;
}

export function pickVideoType(): { mime: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const list: Array<[string, 'mp4' | 'webm']> = [['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm']];
  for (const [mime, ext] of list) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number, lines: number) {
  const words = text.split(' '); let line = '', n = 0;
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (ctx.measureText(t).width > max && line) { ctx.fillText(line, x, y + n * lh); n++; line = w; if (n >= lines) return; } else line = t;
  }
  if (n < lines) ctx.fillText(line, x, y + n * lh);
}

export class LabRecorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private raf = 0;
  private out = document.createElement('canvas');
  private audioCtx: AudioContext | null = null;
  private startedAt = 0;
  type = pickVideoType();
  constructor(private src: RecorderSources, private mic: MediaStream | null, private width = 1280, private height = 720) {
    this.out.width = width; this.out.height = height;
  }
  get seconds() { return this.startedAt ? (Date.now() - this.startedAt) / 1000 : 0; }

  private draw = () => {
    const c = this.out.getContext('2d')!, W = this.width, H = this.height;
    c.fillStyle = '#05070a'; c.fillRect(0, 0, W, H);
    const v = this.src.view; // fit the 3D view into the frame without stretching it
    const k = Math.min(W / v.width, H / v.height); const vw = v.width * k, vh = v.height * k;
    c.drawImage(v, (W - vw) / 2, (H - vh) / 2, vw, vh);
    if (this.src.overlay && this.src.overlay.width) c.drawImage(this.src.overlay, (W - vw) / 2, (H - vh) / 2, vw, vh);
    const cap = this.src.caption();
    if (cap) {
      c.fillStyle = 'rgba(5,7,10,0.78)'; c.fillRect(0, H - 130, W, 130);
      c.fillStyle = '#4ce5d6'; c.font = '600 26px system-ui, sans-serif'; c.fillText(cap.title, 40, H - 92);
      c.fillStyle = '#eef2f6'; c.font = '22px system-ui, sans-serif'; wrap(c, cap.text, 40, H - 58, W - 80, 28, 2);
    }
    const cam = this.src.camera;
    if (cam && cam.videoWidth) {
      const r = 92, cx = 40 + r, cy = 40 + r; c.save(); c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.clip();
      const s = Math.min(cam.videoWidth, cam.videoHeight); c.drawImage(cam, (cam.videoWidth - s) / 2, (cam.videoHeight - s) / 2, s, s, cx - r, cy - r, r * 2, r * 2); c.restore();
      c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    }
    if (this.src.watermark) { c.fillStyle = 'rgba(255,255,255,0.55)'; c.font = '600 18px system-ui, sans-serif'; const w = c.measureText(this.src.watermark).width; c.fillText(this.src.watermark, W - w - 24, 36); }
    this.raf = requestAnimationFrame(this.draw);
  };

  start() {
    if (!this.type) throw new Error('This browser cannot record video. Try Chrome, Edge or Safari 14.1 or newer.');
    const stream = this.out.captureStream(30);
    if (this.mic && this.mic.getAudioTracks().length) {
      this.audioCtx = new AudioContext(); const dest = this.audioCtx.createMediaStreamDestination();
      this.audioCtx.createMediaStreamSource(this.mic).connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    }
    this.rec = new MediaRecorder(stream, { mimeType: this.type.mime, videoBitsPerSecond: 5_000_000 });
    this.chunks = []; this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(500); this.startedAt = Date.now(); this.draw();
  }

  /** Stops and returns the finished file. */
  stop(): Promise<{ blob: Blob; ext: 'mp4' | 'webm'; seconds: number }> {
    return new Promise((resolve, reject) => {
      const rec = this.rec; if (!rec) return reject(new Error('Not recording.'));
      const seconds = this.seconds;
      rec.onstop = () => { cancelAnimationFrame(this.raf); void this.audioCtx?.close(); resolve({ blob: new Blob(this.chunks, { type: this.type!.mime.split(';')[0] }), ext: this.type!.ext, seconds }); };
      rec.onerror = () => reject(new Error('Recording failed.'));
      rec.stop();
    });
  }
}
