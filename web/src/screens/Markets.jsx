import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { Link, navigate } from '@/lib/router';
import { closesLabel } from '@/lib/format';
import { Barbell } from '@/components/Barbell';
import { Empty, Loading, LoadError } from '@/components/Empty';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

export function MarketsScreen({ filter }) {
  const { data, error, loading, reload } = useLoad(() => api.markets(filter), [filter]);
  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <h1 className="font-display text-5xl leading-none font-extrabold">Markets</h1>
        <Tabs value={filter} onValueChange={(v) => navigate(v === 'settled' ? '/settled' : '/', { replace: true })}>
          <TabsList>
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="settled">Settled</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {loading && !data ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} onRetry={reload} />
      ) : data.markets.length === 0 ? (
        filter === 'open' ? (
          <Empty
            title="No open markets"
            action={
              <Button asChild size="lg">
                <Link to="/new">Make a market</Link>
              </Button>
            }
          >
            Ask your friends something they can’t agree on.
          </Empty>
        ) : (
          <Empty title="Nothing settled yet">Settled markets and who owes what show up here.</Empty>
        )
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {data.markets.map((m) => (
            <li key={m.id}>
              <MarketCard market={m} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MarketCard({ market: m }) {
  const people = m.pools.yes.bettors + m.pools.no.bettors;
  return (
    <Link
      to={`/m/${m.id}`}
      className="glass focus-visible:ring-ring/50 flex flex-col gap-4 rounded-[1.75rem] p-5 transition-all duration-300 ease-out outline-none hover:-translate-y-0.5 focus-visible:ring-[3px] active:scale-[0.99]"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-display text-2xl leading-tight font-bold">{m.question}</h2>
        {m.status === 'resolved' && <Badge variant={m.outcome}>{m.outcome === 'yes' ? 'Yes' : 'No'}</Badge>}
        {m.status === 'void' && <Badge variant="secondary">Called off</Badge>}
      </div>
      <Barbell pools={m.pools} />
      <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
        {m.status === 'open' && <span>{m.bettingOpen ? closesLabel(m.closesAt) : 'Waiting on the result'}</span>}
        <span>{people === 1 ? '1 person in' : `${people} people in`}</span>
        <span>By {m.creatorName}</span>
      </div>
    </Link>
  );
}
