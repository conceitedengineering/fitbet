import { useMemo, useState } from 'react';
import { ChevronLeft, Minus, Plus, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { projectedReturn, validateStake, repLabel, MAX_REPS } from '@shared/core.js';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { Link } from '@/lib/router';
import { EXERCISES, closesLabel, exerciseSummary, pct } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Barbell } from '@/components/Barbell';
import { Loading, LoadError } from '@/components/Empty';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';

export function MarketScreen({ id, me }) {
  const { data, error, loading, reload } = useLoad(() => api.market(id), [id]);
  if (loading && !data) return <Loading />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  const { market: m, bets, obligations } = data;
  const mine = bets.filter((b) => b.userId === me.id);

  const share = async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: m.question, text: `Bet reps on this: ${m.question}`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copied. Send it to your friends.');
      }
    } catch {
      // They closed the share sheet.
    }
  };

  return (
    <section className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <Link to="/" className="text-muted-foreground hover:text-foreground -ml-1 inline-flex items-center gap-1 text-sm font-semibold">
            <ChevronLeft className="size-4" /> Markets
          </Link>
          <Button variant="outline" size="sm" onClick={share}>
            <Share2 /> Share
          </Button>
        </div>
        <h1 className="font-display max-w-[20ch] text-[clamp(2.5rem,9vw,4rem)] leading-[0.95] font-extrabold tracking-tight">{m.question}</h1>
        {m.details && <p className="text-muted-foreground max-w-prose">{m.details}</p>}
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Made by {m.creatorName}</span>
          {m.status === 'open' && <Badge variant="outline">{m.bettingOpen ? closesLabel(m.closesAt) : 'Betting closed'}</Badge>}
          {m.status === 'resolved' && <Badge variant={m.outcome}>Resolved {m.outcome}</Badge>}
          {m.status === 'void' && <Badge variant="secondary">Called off</Badge>}
        </div>
      </header>

      <div className="grid items-start gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardContent className="flex flex-col gap-4">
              <Barbell pools={m.pools} size="lg" />
              <div className="text-muted-foreground grid gap-1 text-sm sm:grid-cols-2">
                <span><span className="text-yes-ink font-semibold">Yes:</span> {exerciseSummary(m.pools.yes.byExercise)}</span>
                <span><span className="text-no-ink font-semibold">No:</span> {exerciseSummary(m.pools.no.byExercise)}</span>
              </div>
            </CardContent>
          </Card>
          <BetsCard bets={bets} me={me} />
        </div>
        <div className="flex flex-col gap-4">
          {m.bettingOpen && <BetForm market={m} bets={bets} lockedSide={mine[0]?.side} onDone={reload} />}
          {m.status === 'open' && !m.bettingOpen && (
            <Card>
              <CardHeader>
                <CardTitle>Betting is closed</CardTitle>
                <CardDescription>Waiting for {m.creatorName} to call the result.</CardDescription>
              </CardHeader>
            </Card>
          )}
          {m.status === 'open' && m.createdBy === me.id && <ResolveCard market={m} onDone={reload} />}
          {m.status !== 'open' && <SettlementCard market={m} obligations={obligations} me={me} />}
        </div>
      </div>
    </section>
  );
}

function BetsCard({ bets, me }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{bets.length ? `Bets (${bets.length})` : 'No bets yet'}</CardTitle>
        {!bets.length && <CardDescription>Be the first to put reps on it.</CardDescription>}
      </CardHeader>
      {bets.length > 0 && (
        <CardContent>
          <ul className="divide-y">
            {[...bets].reverse().map((b) => (
              <li key={b.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className={cn('h-7 w-2.5 shrink-0 rounded-full', b.side === 'yes' ? 'bg-yes shadow-[0_0_12px_var(--yes)]' : 'bg-no shadow-[0_0_12px_var(--no)]')} aria-hidden="true" />
                <span className="flex-1 font-semibold">
                  {b.userId === me.id ? 'You' : b.name} <span className="text-muted-foreground font-normal">bet {b.side}</span>
                </span>
                <span className="text-sm">{repLabel(b.exercise, b.reps)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}

function BetForm({ market: m, bets, lockedSide, onDone }) {
  const [side, setSide] = useState(lockedSide || 'yes');
  const [exercise, setExercise] = useState('pushups');
  const [reps, setReps] = useState(20);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stake = { side, exercise, reps: Number(reps) };
  const problem = validateStake(stake);
  const win = useMemo(() => (problem ? 0 : projectedReturn(bets, side, exercise, Number(reps))), [bets, side, exercise, reps, problem]);
  const other = side === 'yes' ? 'no' : 'yes';
  const clamp = (n) => Math.max(1, Math.min(MAX_REPS, Math.round(Number(n) || 0)));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.bet(m.id, stake);
      toast(`You bet ${side} with ${repLabel(exercise, stake.reps)}.`);
      onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{lockedSide ? `Add to your ${lockedSide} bet` : 'Place a bet'}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <ToggleGroup type="single" value={side} onValueChange={(v) => v && setSide(v)} className="grid grid-cols-2" aria-label="Side">
            {['yes', 'no'].map((s) => (
              <ToggleGroupItem
                key={s}
                value={s}
                disabled={!!lockedSide && lockedSide !== s}
                className={cn(
                  'h-auto flex-col items-start gap-0 rounded-[1.25rem] px-5 py-4 text-left',
                  s === 'yes' ? 'data-[state=on]:bg-yes data-[state=on]:border-yes' : 'data-[state=on]:bg-no data-[state=on]:border-no',
                  'data-[state=on]:text-white'
                )}
              >
                <span className="font-display text-3xl leading-none font-extrabold">{s === 'yes' ? 'Yes' : 'No'}</span>
                <span className="text-xs font-medium opacity-80">{pct(s === 'yes' ? m.pools.yesShare : 1 - m.pools.yesShare)} now</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <div className="grid gap-2">
            <Label>Exercise</Label>
            <ToggleGroup type="single" value={exercise} onValueChange={(v) => v && setExercise(v)} aria-label="Exercise">
              {Object.entries(EXERCISES).map(([key, ex]) => (
                <ToggleGroupItem key={key} value={key} size="sm" className="rounded-full px-3.5">
                  {ex.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="reps">Reps</Label>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="icon" className="size-12" aria-label="Five fewer" onClick={() => setReps(clamp(Number(reps) - 5))}>
                <Minus />
              </Button>
              <Input
                id="reps"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_REPS}
                value={reps}
                onChange={(e) => setReps(e.target.value)}
                className="font-display h-12 text-center !text-3xl font-extrabold"
              />
              <Button type="button" variant="outline" size="icon" className="size-12" aria-label="Five more" onClick={() => setReps(clamp(Number(reps) + 5))}>
                <Plus />
              </Button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[10, 25, 50, 100].map((n) => (
                <Button key={n} type="button" variant={Number(reps) === n ? 'secondary' : 'outline'} size="sm" onClick={() => setReps(n)}>
                  {n}
                </Button>
              ))}
            </div>
          </div>

          {!problem && (
            <p className="text-muted-foreground text-sm">
              {win > 0 ? (
                <>
                  If {side} wins, the {other} side owes you about <strong className="text-foreground">{Math.round(win)} push-ups’ worth</strong> of their reps.{' '}
                </>
              ) : (
                <>Nobody is on {other} yet. If it stays that way, nobody owes anything. </>
              )}
              If {other} wins, you owe {repLabel(exercise, stake.reps)}.
            </p>
          )}
          {(error || (problem && reps !== '')) && <p className="text-destructive text-sm font-medium" role="alert">{error || problem}</p>}
          <Button type="submit" size="lg" variant={side} disabled={busy || !!problem}>
            Bet {side} with {problem ? 'reps' : repLabel(exercise, stake.reps)}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ResolveCard({ market: m, onDone }) {
  const call = async (outcome) => {
    try {
      const { obligations } = await api.resolve(m.id, outcome);
      toast(outcome === 'void' ? 'Market called off.' : `Resolved ${outcome}. ${obligations.length} rep ${obligations.length === 1 ? 'debt' : 'debts'} created.`);
      onDone();
    } catch (err) {
      toast(err.message);
    }
  };
  const confirm = {
    yes: ['Resolve this market as yes?', 'Everyone who bet no will owe their reps. This can’t be undone.', 'Resolve yes'],
    no: ['Resolve this market as no?', 'Everyone who bet yes will owe their reps. This can’t be undone.', 'Resolve no'],
    void: ['Call this market off?', 'Nobody will owe anything, and the market can’t be reopened.', 'Call it off'],
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Call the result</CardTitle>
        <CardDescription>You made this market, so you decide how it ends. Resolving stops betting and sends the losing side their reps to pay.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {['yes', 'no', 'void'].map((o) => (
          <AlertDialog key={o}>
            <AlertDialogTrigger asChild>
              <Button variant={o === 'void' ? 'outline' : o}>{confirm[o][2]}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{confirm[o][0]}</AlertDialogTitle>
                <AlertDialogDescription>{confirm[o][1]}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Not yet</AlertDialogCancel>
                <AlertDialogAction variant={o === 'void' ? 'default' : o} onClick={() => call(o)}>
                  {confirm[o][2]}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        ))}
      </CardContent>
    </Card>
  );
}

function SettlementCard({ market: m, obligations, me }) {
  if (m.status === 'void') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Called off</CardTitle>
          <CardDescription>Nobody owes anything on this one.</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Who owes what</CardTitle>
        {!obligations.length && <CardDescription>Everyone was on the same side, so nobody owes anything.</CardDescription>}
      </CardHeader>
      {obligations.length > 0 && (
        <CardContent>
          <ul className="divide-y">
            {obligations.map((o) => {
              const iOwe = o.debtorId === me.id;
              const owedMe = o.creditorId === me.id;
              const text = `${iOwe ? 'You owe' : `${o.debtorName} owes`} ${owedMe ? 'you' : o.creditorName} ${repLabel(o.exercise, o.reps)}`;
              return (
                <li key={o.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  {iOwe || owedMe ? (
                    <Link to={`/debts/${o.id}`} className="font-semibold underline-offset-4 hover:underline">
                      {text}
                    </Link>
                  ) : (
                    <span>{text}</span>
                  )}
                  <StatusBadge status={o.status} />
                </li>
              );
            })}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}
