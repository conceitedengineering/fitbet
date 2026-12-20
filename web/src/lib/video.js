// Camera, recording and live video for paying up reps.

export const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
export const MAX_RECORD_SECONDS = 180;
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];

export function cameraProblem() {
  if (typeof window === 'undefined') return null;
  if (!window.isSecureContext) return 'The camera only works over https. Open Fitbet from its https address to record.';
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser can’t open the camera. Try Safari or Chrome, or upload a clip instead.';
  if (typeof MediaRecorder === 'undefined') return 'This browser can’t record video. Upload a clip instead.';
  return null;
}

/** Best format this browser records. Safari records mp4, Chrome and Firefox webm. */
export function recordingType() {
  const options = ['video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  return options.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

/** Opens the camera at a modest size: reps don't need 4K, and small files stay in free storage. */
export async function openCamera(facing = 'user') {
  const video = { facingMode: facing, width: { ideal: 640 }, height: { ideal: 640 }, frameRate: { ideal: 24, max: 30 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: true });
  } catch (err) {
    if (err.name === 'NotAllowedError') throw new Error('Camera access is blocked. Allow it in your browser settings and try again.');
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
  }
}

export function stopStream(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** MediaRecorder at about 0.8 Mbps, so a minute of reps is around 6 MB. */
export class Recorder {
  constructor(stream) {
    this.type = recordingType();
    const options = { videoBitsPerSecond: 800_000, audioBitsPerSecond: 48_000 };
    if (this.type) options.mimeType = this.type;
    this.rec = new MediaRecorder(stream, options);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.startedAt = 0;
  }
  start() {
    this.chunks = [];
    this.startedAt = Date.now();
    this.rec.start(1000);
  }
  stop() {
    return new Promise((resolve) => {
      const done = () => resolve(new Blob(this.chunks, { type: (this.rec.mimeType || this.type || 'video/webm').split(';')[0] }));
      if (this.rec.state === 'inactive') return done();
      this.rec.onstop = done;
      this.rec.stop();
    });
  }
}

/**
 * One side of a live session over a WebSocket to the debt's Durable Object.
 * The person paying is the host and sends video; the person owed watches.
 * Video goes peer to peer; the socket only carries setup messages.
 */
export class LiveLink {
  constructor(obligationId, role, handlers = {}) {
    this.role = role;
    this.handlers = handlers;
    this.stream = null;
    this.pc = null;
    this.peerOnline = false;
    this.closed = false;
    this.queue = [];
    this.url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/obligations/${obligationId}/live`;
    this.connect();
  }

  connect() {
    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => {
      this.queue.splice(0).forEach((m) => this.ws.send(m));
      this.handlers.onStatus?.('connected');
    };
    this.ws.onmessage = (e) => {
      const { event, data } = JSON.parse(e.data);
      if (event === 'peer') this.onPeer(data);
      else if (event === 'signal') this.onSignal(data);
      else if (event === 'proof') this.handlers.onProof?.(data);
      else if (event === 'review') this.handlers.onReview?.(data);
    };
    this.ws.onclose = () => {
      if (this.closed) return;
      this.handlers.onStatus?.('reconnecting');
      setTimeout(() => !this.closed && this.connect(), 2000);
    };
  }

  send(type, payload) {
    const msg = JSON.stringify({ type, payload });
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(msg);
    else this.queue.push(msg);
  }

  share(stream) {
    this.stream = stream;
    if (this.peerOnline) this.call();
  }

  onPeer({ role, online }) {
    if (role === this.role) return;
    this.peerOnline = online;
    this.handlers.onPeer?.({ role, online });
    if (this.role === 'host' && online && this.stream) this.call();
    if (!online) this.closePeer();
  }

  newPeer() {
    this.closePeer();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => e.candidate && this.send('ice', e.candidate.toJSON());
    pc.ontrack = (e) => this.handlers.onRemoteStream?.(e.streams[0]);
    this.pc = pc;
    return pc;
  }

  async call() {
    const pc = this.newPeer();
    this.stream.getTracks().forEach((t) => pc.addTrack(t, this.stream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.send('offer', { type: offer.type, sdp: offer.sdp });
  }

  async onSignal({ type, payload }) {
    try {
      if (type === 'offer' && this.role === 'viewer') {
        const pc = this.newPeer();
        await pc.setRemoteDescription(payload);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.send('answer', { type: answer.type, sdp: answer.sdp });
      } else if (type === 'answer' && this.pc) await this.pc.setRemoteDescription(payload);
      else if (type === 'ice' && this.pc) await this.pc.addIceCandidate(payload);
      else if (type === 'reps') this.handlers.onReps?.(payload);
      else if (type === 'bye') this.closePeer();
    } catch (err) {
      console.warn('Live signal failed', err);
    }
  }

  sendReps(count) {
    this.send('reps', { count });
  }

  closePeer() {
    this.pc?.close();
    this.pc = null;
  }

  close() {
    this.closed = true;
    if (this.role === 'host') this.send('bye', null);
    this.closePeer();
    this.ws.close();
  }
}
