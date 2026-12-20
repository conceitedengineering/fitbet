import { useEffect, useRef, useState } from 'react';
import { Camera, ChevronLeft, Radio, ScanLine, SwitchCamera, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { repLabel } from '@shared/core.js';
import { supportsCv } from '@shared/repcount.js';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { Link } from '@/lib/router';
import { EXERCISES } from '@/lib/format';
import { cameraProblem, openCamera, stopStream, Recorder, LiveLink, MAX_UPLOAD_BYTES, MAX_RECORD_SECONDS } from '@/lib/video';
import { cn } from '@/lib/utils';
import { Loading, LoadError } from '@/components/Empty';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export function DebtScreen({ id, me }) {
  const { data, error, loading, reload } = useLoad(() => api.obligation(id), [id]);
  if (loading && !data) return <Loading />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  const o = data.obligation;
  const iOwe = o.debtor.id === me.id;
  const other = iOwe ? o.creditor.name : o.debtor.name;
  const label = EXERCISES[o.exercise]?.label ?? o.exercise;
  const latest = o.proofs[0];

  let body;
  if (o.status === 'verified') {
    body = (
      <Card>
        <CardHeader>
          <CardTitle>{iOwe ? 'Paid in full' : `${other} paid up`}</CardTitle>
        </CardHeader>
        {latest && (
          <CardContent>
            <Proof proof={latest} owed={o.reps} />
          </CardContent>
        )}
      </Card>
    );
  } else if (o.status === 'submitted') {
    body = iOwe ? (
      <Card>
        <CardHeader>
          <CardTitle>Waiting for {other} to review</CardTitle>
          <CardDescription>You’ll see it here when they approve it or ask for a redo.</CardDescription>
        </CardHeader>
        <CardContent>
          <Proof proof={latest} owed={o.reps} />
        </CardContent>
      </Card>
    ) : (
      <Review obligation={o} proof={latest} onDone={reload} />
    );
  } else if (iOwe) {
    body = (
      <>
        {latest?.status === 'rejected' && (
          <Card className="border-no/40">
            <CardHeader>
              <CardTitle>{other} asked for a redo</CardTitle>
              <CardDescription className="text-foreground">{latest.reviewNote}</CardDescription>
            </CardHeader>
          </Card>
        )}
        <PayUp obligation={o} other={other} onDone={reload} />
      </>
    );
  } else {
    body = <Watch obligation={o} other={other} onDone={reload} />;
  }

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-5">
      <header className="flex flex-col gap-2">
        <Link to="/ledger" className="text-muted-foreground hover:text-foreground -ml-1 inline-flex items-center gap-1 text-sm font-semibold">
          <ChevronLeft className="size-4" /> Ledger
        </Link>
        <div className="flex items-end gap-4">
          <span className="font-display text-8xl leading-[0.8] font-extrabold tracking-tight">{o.reps}</span>
          <div className="pb-1">
            <div className="font-display text-2xl leading-tight font-bold">{iOwe ? `${label} you owe ${other}` : `${label} ${other} owes you`}</div>
            <StatusBadge status={o.status} lastProof={latest?.status} />
          </div>
        </div>
        <p className="text-muted-foreground text-sm">
          From{' '}
          <Link to={`/m/${o.marketId}`} className="text-foreground font-medium underline underline-offset-4">
            {o.question}
          </Link>
        </p>
      </header>
      {body}
      {o.proofs.length > 1 && (
        <Card>
          <CardHeader>
            <CardTitle>Earlier videos</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {o.proofs.slice(1).map((p) => (
              <Proof key={p.id} proof={p} owed={o.reps} />
            ))}
          </CardContent>
        </Card>
      )}
    </section>
  );
}

function Proof({ proof, owed }) {
  const kind = { recorded: 'Recorded in Fitbet', upload: 'Uploaded clip', live: 'Recorded during a live session' }[proof.kind];
  return (
    <div className="flex flex-col gap-2">
      {proof.url && <video src={proof.url} controls playsInline preload="metadata" className="max-h-[60dvh] w-full rounded-2xl bg-[#121418]" />}
      {proof.cvReps != null && <CvVerdict counted={proof.cvReps} owed={owed} />}
      <p className="text-muted-foreground text-sm">
        {kind}
        {proof.repsCounted != null && `, ${proof.repsCounted} reps tapped`}.
      </p>
      {proof.note && <p>{proof.note}</p>}
      {proof.status === 'rejected' && <p className="text-no-ink text-sm font-medium">Sent back: {proof.reviewNote}</p>}
    </div>
  );
}

function CvVerdict({ counted, owed }) {
  const full = counted >= owed;
  return (
    <div className={cn('flex items-center gap-3 rounded-2xl px-4 py-3', full ? 'bg-paid/12 text-paid-ink' : 'bg-owed/20 text-owed-ink')}>
      <ScanLine className="size-5 shrink-0" />
      <p className="text-sm font-semibold">
        The camera counted {counted} of {owed} reps.{' '}
        <span className="font-normal opacity-80">{full ? 'Watch it to be sure.' : 'Watch it to check the rest.'}</span>
      </p>
    </div>
  );
}

function Review({ obligation: o, proof, onDone }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async (decision) => {
    if (decision === 'reject' && !note.trim()) return toast('Say what they should redo, so they know.');
    setBusy(true);
    try {
      await api.review(proof.id, decision, note);
      toast(decision === 'approve' ? `Approved. ${o.debtor.name}’s reps are paid.` : 'Sent back for a redo.');
      onDone();
    } catch (err) {
      toast(err.message);
      setBusy(false);
    }
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Check {o.debtor.name}’s {repLabel(o.exercise, o.reps)}</CardTitle>
        <CardDescription>Watch the video, then approve it or ask for a redo.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Proof proof={proof} owed={o.reps} />
        <div className="grid gap-2">
          <Label htmlFor="review-note">Note</Label>
          <Textarea id="review-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Needed if you ask for a redo" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="paid" size="lg" disabled={busy} onClick={() => decide('approve')}>
            Approve reps
          </Button>
          <Button variant="outline" size="lg" disabled={busy} onClick={() => decide('reject')}>
            Ask for a redo
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** The person owed waits here. If the payer goes live, their camera appears. */
function Watch({ obligation: o, other, onDone }) {
  const video = useRef(null);
  const [live, setLive] = useState(false);
  const [count, setCount] = useState(null);
  useEffect(() => {
    let link;
    try {
      link = new LiveLink(o.id, 'viewer', {
        onRemoteStream: (stream) => {
          video.current.srcObject = stream;
          video.current.play().catch(() => {});
          setLive(true);
        },
        onPeer: ({ role, online }) => role === 'host' && !online && setLive(false),
        onReps: ({ count: n, cv }) => setCount({ n, cv }),
        onProof: () => {
          toast(`${other} sent their video.`);
          onDone();
        },
      });
    } catch {
      // Live viewing isn't available in this browser; the video still arrives later.
    }
    return () => link?.close();
  }, [o.id, other, onDone]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Waiting for {other} to pay up</CardTitle>
        <CardDescription>
          {other} can record a video, upload one, or do the reps live while you watch. Keep this page open to see them live.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Stage>
          <video ref={video} autoPlay playsInline muted className="size-full object-cover" />
          {!live && <StageMessage>{other} isn’t live right now.</StageMessage>}
          {live && (
            <RecBadge>
              Live{count != null && `, ${count.n} of ${o.reps}${count.cv ? ' counted by camera' : ''}`}
            </RecBadge>
          )}
        </Stage>
      </CardContent>
    </Card>
  );
}

function PayUp({ obligation: o, other, onDone }) {
  const problem = cameraProblem();
  const [mode, setMode] = useState(problem ? 'upload' : 'record');
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pay {other} {repLabel(o.exercise, o.reps)}</CardTitle>
        <CardDescription>Do the reps on video. {other} watches it and approves.</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs value={mode} onValueChange={setMode}>
          <TabsList className="w-full">
            <TabsTrigger value="record">
              <Camera /> Record
            </TabsTrigger>
            <TabsTrigger value="upload">
              <Upload /> Upload
            </TabsTrigger>
            <TabsTrigger value="live">
              <Radio /> Live
            </TabsTrigger>
          </TabsList>
          {problem && mode !== 'upload' && <p className="text-destructive text-sm">{problem}</p>}
          <TabsContent value="record">{mode === 'record' && !problem && <CameraFlow obligation={o} other={other} onDone={onDone} />}</TabsContent>
          <TabsContent value="upload">{mode === 'upload' && <UploadFlow obligation={o} other={other} onDone={onDone} />}</TabsContent>
          <TabsContent value="live">{mode === 'live' && !problem && <CameraFlow live obligation={o} other={other} onDone={onDone} />}</TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}

function Stage({ children }) {
  return <div className="relative mx-auto aspect-[3/4] max-h-[65dvh] w-full overflow-hidden rounded-[1.5rem] bg-[#121418] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.08),0_20px_40px_-20px_rgb(0_0_0/0.5)] sm:aspect-video">{children}</div>;
}
function StageMessage({ children }) {
  return <div className="absolute inset-0 grid place-items-center p-8 text-center text-balance text-white/85">{children}</div>;
}
function RecBadge({ children }) {
  return (
    <div className="absolute top-3 left-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-sm font-semibold text-white backdrop-blur-xl">
      <span className="rec-dot bg-no size-2.5 rounded-full" />
      {children}
    </div>
  );
}

/** Record in the browser, on your own or live while the other person watches. */
function CameraFlow({ obligation: o, other, live = false, onDone }) {
  const video = useRef(null);
  const stream = useRef(null);
  const recorder = useRef(null);
  const link = useRef(null);
  const [phase, setPhase] = useState('off'); // off, ready, recording, review
  const [facing, setFacing] = useState('user');
  const [count, setCount] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState(null);
  const [message, setMessage] = useState('');
  const [watching, setWatching] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // Camera counting for push-ups and pull-ups. Falls back to tapping if the model can't load.
  const cv = supportsCv(o.exercise);
  const canvas = useRef(null);
  const pose = useRef(null);
  const tracker = useRef(null);
  const [cvState, setCvState] = useState(cv ? 'idle' : 'off'); // idle, loading, ready, failed, off
  const [tracking, setTracking] = useState(true);
  const [cvCount, setCvCount] = useState(null);
  const counting = cv && cvState === 'ready';

  useEffect(
    () => () => {
      tracker.current?.stop();
      stopStream(stream.current);
      link.current?.close();
    },
    []
  );

  function loadCounter() {
    if (!cv || pose.current || cvState === 'loading') return;
    setCvState('loading');
    import('@/lib/pose')
      .then((m) => m.loadPose())
      .then((landmarker) => {
        pose.current = landmarker;
        setCvState('ready');
      })
      .catch((err) => {
        console.warn('Pose model failed to load', err);
        setCvState('failed');
      });
  }

  useEffect(() => {
    if (phase !== 'recording') return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - recorder.current.startedAt) / 1000);
      setSeconds(s);
      if (s >= MAX_RECORD_SECONDS) stop();
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  async function cameraOn(face = facing) {
    setMessage('');
    try {
      stopStream(stream.current);
      stream.current = await openCamera(face);
    } catch (err) {
      setMessage(err.message);
      return;
    }
    const v = video.current;
    v.removeAttribute('src');
    v.srcObject = stream.current;
    v.muted = true;
    v.controls = false;
    v.play().catch(() => {});
    loadCounter();
    if (live) {
      link.current?.close();
      link.current = new LiveLink(o.id, 'host', {
        onPeer: ({ role, online }) => role === 'viewer' && setWatching(online),
      });
      link.current.share(stream.current);
    }
    setPhase('ready');
  }

  function start() {
    recorder.current = new Recorder(stream.current);
    recorder.current.start();
    setCount(0);
    setCvCount(null);
    setSeconds(0);
    if (counting) {
      setCvCount(0);
      import('@/lib/pose').then(({ PoseCounter }) => {
        tracker.current = new PoseCounter(pose.current, o.exercise, {
          video: video.current,
          canvas: canvas.current,
          onUpdate: ({ count: n, tracking: t }) => {
            setTracking(t);
            setCvCount((prev) => {
              if (n !== prev) link.current?.send('reps', { count: n, cv: true });
              return n;
            });
          },
        });
        tracker.current.start();
      });
    }
    setPhase('recording');
  }

  async function stop() {
    if (tracker.current) {
      setCvCount(tracker.current.stop());
      tracker.current = null;
    }
    const b = await recorder.current.stop();
    setBlob(b);
    if (!live) {
      stopStream(stream.current);
      stream.current = null;
      const v = video.current;
      v.srcObject = null;
      v.src = URL.createObjectURL(b);
      v.muted = false;
      v.controls = true;
    }
    setPhase('review');
  }

  function tap() {
    setCount((c) => {
      const n = c + 1;
      link.current?.sendReps(n);
      return n;
    });
    navigator.vibrate?.(12);
  }

  async function send() {
    if (blob.size > MAX_UPLOAD_BYTES) return toast('That video is over 30 MB. Record a shorter one.');
    setBusy(true);
    try {
      await api.sendProof(o.id, blob, { kind: live ? 'live' : 'recorded', repsCounted: counting ? null : count, cvReps: cvCount, note });
      toast(`Sent. ${other} will review it.`);
      onDone();
    } catch (err) {
      toast(err.message);
      setBusy(false);
    }
  }

  const done = count >= o.reps;
  const mmss = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="flex flex-col gap-3">
      <Stage>
        <video ref={video} autoPlay playsInline muted className={cn('size-full object-cover', facing === 'user' && phase !== 'review' && '-scale-x-100')} />
        <canvas ref={canvas} className={cn('pointer-events-none absolute inset-0 size-full', facing === 'user' && '-scale-x-100')} aria-hidden="true" />
        {cv && phase === 'ready' && (
          <div className="absolute bottom-3 left-3 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-xl">
            <ScanLine className="size-4" />
            {cvState === 'loading' ? 'Getting the rep counter ready…' : cvState === 'ready' ? 'Rep counter ready. Keep your arms in view.' : 'Rep counter unavailable, tap to count instead.'}
          </div>
        )}
        {phase === 'off' && (
          <StageMessage>
            {message ||
              (live
                ? `Go live and ${other} can watch from their ledger. It’s recorded too, so they approve it after.`
                : 'Set your phone where it can see your whole body, then turn on the camera.')}
          </StageMessage>
        )}
        {phase === 'recording' && <RecBadge>{live ? 'Live' : 'Recording'} {mmss}</RecBadge>}
        {phase !== 'off' && phase !== 'review' && (
          <Button size="icon" variant="secondary" className="absolute top-3 right-3 rounded-full opacity-90" aria-label="Switch camera" onClick={() => {
            const next = facing === 'user' ? 'environment' : 'user';
            setFacing(next);
            if (phase === 'ready') cameraOn(next);
          }} disabled={phase === 'recording'}>
            <SwitchCamera />
          </Button>
        )}
      </Stage>

      {phase === 'recording' && counting && (
        <div
          className={cn(
            'sheen font-display flex w-full items-baseline justify-center gap-3 rounded-[1.5rem] px-4 py-4 text-6xl leading-none font-extrabold transition-colors duration-300',
            (cvCount ?? 0) >= o.reps ? 'bg-paid text-paid-foreground' : 'bg-owed text-[#1c1f24]'
          )}
          aria-live="polite"
        >
          {cvCount ?? 0}
          <span className="font-sans text-base font-semibold">
            {(cvCount ?? 0) >= o.reps ? `of ${o.reps}, that’s all of them` : tracking ? `of ${o.reps}, counted by camera` : 'step back so your arms are in view'}
          </span>
        </div>
      )}
      {phase === 'recording' && !counting && (
        <button
          type="button"
          onClick={tap}
          className={cn(
            'sheen font-display flex w-full touch-manipulation items-baseline justify-center gap-3 rounded-[1.5rem] px-4 py-4 text-6xl leading-none font-extrabold transition-all duration-200 select-none active:scale-[0.98]',
            done ? 'bg-paid text-paid-foreground' : 'bg-owed text-[#1c1f24]'
          )}
        >
          {count}
          <span className="font-sans text-base font-semibold">{done ? `of ${o.reps}, that’s all of them` : `of ${o.reps}, tap after each rep`}</span>
        </button>
      )}

      {live && phase !== 'off' && <p className="text-muted-foreground text-sm">{watching ? `${other} is watching.` : `Waiting for ${other} to open this debt.`}</p>}

      {phase === 'off' && (
        <Button size="lg" onClick={() => cameraOn()}>
          <Camera /> Turn on camera
        </Button>
      )}
      {phase === 'ready' && (
        <Button size="lg" variant="no" onClick={start}>
          {live ? 'Go live and start' : 'Start recording'}
        </Button>
      )}
      {phase === 'recording' && (
        <Button size="lg" onClick={stop}>
          {live ? 'Finish' : 'Stop recording'}
        </Button>
      )}
      {phase === 'review' && (
        <div className="flex flex-col gap-3">
          <p>
            {counting ? `The camera counted ${cvCount ?? 0} of ${o.reps}.` : `You counted ${count} of ${o.reps}.`} The video is {(blob.size / 1048576).toFixed(1)} MB.
          </p>
          <div className="grid gap-2">
            <Label htmlFor="rec-note">Note</Label>
            <Textarea id="rec-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should know? Optional." />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" variant="paid" disabled={busy} onClick={send}>
              {busy ? 'Sending…' : `Send to ${other}`}
            </Button>
            <Button size="lg" variant="outline" disabled={busy} onClick={() => (live ? setPhase('ready') : cameraOn())}>
              {live ? 'Start over' : 'Record again'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function UploadFlow({ obligation: o, other, onDone }) {
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState(null);
  const [counted, setCounted] = useState(o.reps);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const pick = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > MAX_UPLOAD_BYTES) {
      e.target.value = '';
      return toast('That clip is over 30 MB. Trim it, or record it in Fitbet, which keeps files small.');
    }
    setFile(f);
    setUrl(URL.createObjectURL(f));
  };
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.sendProof(o.id, file, { kind: 'upload', repsCounted: Number(counted), note });
      toast(`Sent. ${other} will review it.`);
      onDone();
    } catch (err) {
      toast(err.message);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="flex flex-col gap-4">
      <div className="grid gap-2">
        <Label htmlFor="clip">Video</Label>
        <Input id="clip" type="file" accept="video/*" onChange={pick} className="h-auto py-2" />
        <p className="text-muted-foreground text-xs">Up to 30 MB, which is about a minute of phone video. Longer clips: record them here instead.</p>
      </div>
      {url && <video src={url} controls playsInline className="max-h-[50dvh] w-full rounded-2xl bg-[#121418]" />}
      <div className="grid gap-2">
        <Label htmlFor="counted">Reps in the clip</Label>
        <Input id="counted" type="number" inputMode="numeric" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} className="w-32" />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="up-note">Note</Label>
        <Textarea id="up-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should know? Optional." />
      </div>
      <Button type="submit" size="lg" variant="paid" disabled={!file || busy}>
        {busy ? 'Sending…' : 'Send clip for review'}
      </Button>
    </form>
  );
}
