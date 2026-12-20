import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { Link } from '@/lib/router';
import { EXERCISES } from '@/lib/format';
import { Empty, Loading, LoadError } from '@/components/Empty';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function LedgerScreen({ me }) {
  const { data, error, loading, reload } = useLoad(() => api.ledger(), []);
  if (loading && !data) return <Loading />;
  if (error) return <LoadError error={error} onRetry={reload} />;
  const { obligations, totals } = data;
  const open = obligations.filter((o) => o.status !== 'verified');
  const done = obligations.filter((o) => o.status === 'verified');

  return (
    <section className="flex flex-col gap-6">
      <h1 className="font-display text-5xl leading-none font-extrabold">Ledger</h1>
      {obligations.length === 0 ? (
        <Empty
          title="No reps owed yet"
          action={
            <Button asChild size="lg">
              <Link to="/">Find a market</Link>
            </Button>
          }
        >
          When a market you bet on resolves, the reps you owe or are owed land here.
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {Object.entries(totals).map(([ex, t]) => (
              <Card key={ex} className="gap-3 py-4">
                <CardHeader className="px-4">
                  <CardTitle className="text-lg">{EXERCISES[ex]?.label ?? ex}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-1 px-4 text-sm">
                  <Row label="You owe" value={t.iOwe} />
                  <Row label="Owed to you" value={t.owedToMe} />
                  <p className="text-muted-foreground text-xs">
                    Paid {t.paid}, received {t.received}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
          <DebtList title={open.length ? 'Still to settle' : 'All settled'} items={open} me={me} empty="Nobody owes anybody right now." />
          {done.length > 0 && <DebtList title="Paid" items={done} me={me} />}
        </>
      )}
    </section>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <b className="font-display text-2xl leading-none font-extrabold">{value}</b>
    </div>
  );
}

function DebtList({ title, items, me, empty }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      {items.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <ul className="divide-y">
            {items.map((o) => {
              const iOwe = o.debtorId === me.id;
              const label = EXERCISES[o.exercise]?.label ?? o.exercise;
              return (
                <li key={o.id}>
                  <Link to={`/debts/${o.id}`} className="hover:bg-accent flex items-center gap-4 px-5 py-4 transition-colors">
                    <span className="font-display w-12 text-right text-3xl leading-none font-extrabold">{o.reps}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{iOwe ? `${label} you owe ${o.creditorName}` : `${label} ${o.debtorName} owes you`}</span>
                      <span className="text-muted-foreground block truncate text-xs">{o.question}</span>
                    </span>
                    <StatusBadge status={o.status} lastProof={o.lastProofStatus} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
