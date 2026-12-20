// Camera, recording and live video for paying up reps.
import { api } from './api.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];

export function cameraProblem() {
  if (!window.isSecureContext) return 'The camera only works over https or on localhost. Open Fitbet from a secure address to record.';
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser can’t open the camera. Try Safari or Chrome, or upload a clip instead.';
  if (typeof MediaRecorder === 'undefined') return 'This browser can’t record video. Upload a clip instead.';
  return null;
}

/** Best recording format this browser supports. Safari wants mp4, Chrome and Firefox prefer webm. */
export function recordingType() {
  const options = [
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  return options.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

export async function openCamera(facing = 'user') {
  const video = { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: true });
  } catch (err) {
    if (err.name === 'NotAllowedError') throw new Error('Camera access is blocked. Allow it in your browser settings and try again.');
    // Some devices refuse audio or the exact size; try plain video.
    return navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
  }
}

export function stopStream(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Wrap MediaRecorder so stop() resolves to a single Blob. */
export class Recorder {
  constructor(stream) {
    this.type = recordingType();
    this.rec = new MediaRecorder(stream, this.type ? { mimeType: this.type } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.startedAt = 0;
  }
  start() {
    this.chunks = [];
    this.startedAt = Date.now();
    this.rec.start(1000);
  }
  get recording() {
    return this.rec.state === 'recording';
  }
  stop() {
    return new Promise((resolve) => {
      if (this.rec.state === 'inactive') return resolve(this.blob());
      this.rec.onstop = () => resolve(this.blob());
      this.rec.stop();
    });
  }
  blob() {
    const type = (this.rec.mimeType || this.type || 'video/webm').split(';')[0];
    return new Blob(this.chunks, { type });
  }
}

/**
 * One side of a live session. The person paying up is the host and sends
 * video; the person owed is the viewer and only receives.
 * Signalling runs through the Fitbet server; video goes peer to peer.
 */
export class LiveLink {
  constructor(obligationId, { onRemoteStream, onPeer, onReps, onProof, onReview } = {}) {
    this.id = obligationId;
    this.handlers = { onRemoteStream, onPeer, onReps, onProof, onReview };
    this.stream = null;
    this.pc = null;
    this.role = null;
    this.es = new EventSource(`/api/obligations/${obligationId}/live/events`);
    this.es.addEventListener('hello', (e) => (this.role = JSON.parse(e.data).role));
    this.es.addEventListener('peer', (e) => this.onPeer(JSON.parse(e.data)));
    this.es.addEventListener('signal', (e) => this.onSignal(JSON.parse(e.data)));
    this.es.addEventListener('proof', (e) => this.handlers.onProof?.(JSON.parse(e.data)));
    this.es.addEventListener('review', (e) => this.handlers.onReview?.(JSON.parse(e.data)));
  }

  /** Host only: the camera stream to share. */
  share(stream) {
    this.stream = stream;
    if (this.peerOnline) this.call();
  }

  onPeer({ role, online }) {
    if (role === (this.role === 'host' ? 'viewer' : 'host')) this.peerOnline = online;
    this.handlers.onPeer?.({ role, online });
    if (this.role === 'host' && role === 'viewer' && online && this.stream) this.call();
    if (!online) this.closePeer();
  }

  newPeer() {
    this.closePeer();
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => e.candidate && api.signal(this.id, 'ice', e.candidate.toJSON()).catch(() => {});
    pc.ontrack = (e) => this.handlers.onRemoteStream?.(e.streams[0]);
    this.pc = pc;
    return pc;
  }

  async call() {
    const pc = this.newPeer();
    this.stream.getTracks().forEach((t) => pc.addTrack(t, this.stream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await api.signal(this.id, 'offer', { type: offer.type, sdp: offer.sdp });
  }

  async onSignal({ type, payload }) {
    try {
      if (type === 'offer' && this.role === 'viewer') {
        const pc = this.newPeer();
        await pc.setRemoteDescription(payload);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await api.signal(this.id, 'answer', { type: answer.type, sdp: answer.sdp });
      } else if (type === 'answer' && this.pc) {
        await this.pc.setRemoteDescription(payload);
      } else if (type === 'ice' && this.pc) {
        await this.pc.addIceCandidate(payload);
      } else if (type === 'reps') {
        this.handlers.onReps?.(payload);
      } else if (type === 'bye') {
        this.closePeer();
      }
    } catch (err) {
      console.warn('Live signal failed', err);
    }
  }

  sendReps(count) {
    api.signal(this.id, 'reps', { count }).catch(() => {});
  }

  closePeer() {
    this.pc?.close();
    this.pc = null;
  }

  close() {
    if (this.role === 'host') api.signal(this.id, 'bye', null).catch(() => {});
    this.closePeer();
    this.es.close();
  }
}
