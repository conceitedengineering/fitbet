// Camera, recording and live video for paying up reps.
import { api, backend } from './api.js';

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

/** Signalling through the Fitbet server, over server-sent events. */
class ServerTransport {
  constructor(id) {
    this.id = id;
    this.es = new EventSource(`/api/obligations/${id}/live/events`);
  }
  on(event, fn) {
    this.es.addEventListener(event, (e) => fn(JSON.parse(e.data)));
  }
  send(type, payload) {
    return api.signal(this.id, type, payload).catch(() => {});
  }
  close() {
    this.es.close();
  }
}

/**
 * Signalling between tabs of the same browser, for the static build with no
 * server. Open Fitbet in two tabs, signed in as the two people, to try it.
 */
class TabTransport {
  constructor(id, role) {
    this.id = id;
    this.role = role;
    this.fns = {};
    this.ch = new BroadcastChannel(`fitbet-live-${id}`);
    this.events = new BroadcastChannel('fitbet-events');
    this.ch.onmessage = ({ data: m }) => {
      if (m.role === role) return;
      if (m.t === 'join') {
        this.emit('peer', { role: m.role, online: true });
        this.ch.postMessage({ t: 'here', role });
      } else if (m.t === 'here') this.emit('peer', { role: m.role, online: true });
      else if (m.t === 'leave') this.emit('peer', { role: m.role, online: false });
      else if (m.t === 'signal') this.emit('signal', { type: m.type, payload: m.payload });
    };
    this.events.onmessage = ({ data: m }) => m.obligationId === id && this.emit(m.event, m.data);
    this.onHide = () => this.ch.postMessage({ t: 'leave', role });
    addEventListener('pagehide', this.onHide);
    queueMicrotask(() => {
      this.emit('hello', { role });
      this.ch.postMessage({ t: 'join', role });
    });
  }
  on(event, fn) {
    (this.fns[event] ||= []).push(fn);
  }
  emit(event, data) {
    (this.fns[event] || []).forEach((fn) => fn(data));
  }
  send(type, payload) {
    this.ch.postMessage({ t: 'signal', role: this.role, type, payload });
    return Promise.resolve();
  }
  close() {
    this.onHide();
    removeEventListener('pagehide', this.onHide);
    this.ch.close();
    this.events.close();
  }
}

/** True when live sessions can only run between tabs on this device. */
export const liveIsSameDevice = backend === 'local';

/**
 * One side of a live session. The person paying up is the host and sends
 * video; the person owed is the viewer and only receives. Video goes peer
 * to peer; only the setup messages pass through the transport.
 */
export class LiveLink {
  constructor(obligationId, role, { onRemoteStream, onPeer, onReps, onProof, onReview } = {}) {
    this.id = obligationId;
    this.role = role;
    this.handlers = { onRemoteStream, onPeer, onReps, onProof, onReview };
    this.stream = null;
    this.pc = null;
    this.peerOnline = false;
    this.t = backend === 'local' ? new TabTransport(obligationId, role) : new ServerTransport(obligationId);
    this.t.on('peer', (d) => this.onPeer(d));
    this.t.on('signal', (d) => this.onSignal(d));
    this.t.on('proof', (d) => this.handlers.onProof?.(d));
    this.t.on('review', (d) => this.handlers.onReview?.(d));
  }

  /** Host only: the camera stream to share. */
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
    pc.onicecandidate = (e) => e.candidate && this.t.send('ice', e.candidate.toJSON());
    pc.ontrack = (e) => this.handlers.onRemoteStream?.(e.streams[0]);
    this.pc = pc;
    return pc;
  }

  async call() {
    const pc = this.newPeer();
    this.stream.getTracks().forEach((tr) => pc.addTrack(tr, this.stream));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await this.t.send('offer', { type: offer.type, sdp: offer.sdp });
  }

  async onSignal({ type, payload }) {
    try {
      if (type === 'offer' && this.role === 'viewer') {
        const pc = this.newPeer();
        await pc.setRemoteDescription(payload);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await this.t.send('answer', { type: answer.type, sdp: answer.sdp });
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
    this.t.send('reps', { count });
  }

  closePeer() {
    this.pc?.close();
    this.pc = null;
  }

  close() {
    if (this.role === 'host') this.t.send('bye', null);
    this.closePeer();
    this.t.close();
  }
}
