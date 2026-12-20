import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { navigate } from '@/lib/router';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

function inAWeek() {
  const d = new Date(Date.now() + 7 * 86400000);
  d.setMinutes(0, 0, 0);
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function NewMarketScreen() {
  const [question, setQuestion] = useState('');
  const [details, setDetails] = useState('');
  const [closes, setCloses] = useState(inAWeek);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { market } = await api.createMarket({ question, details, closesAt: new Date(closes).toISOString() });
      toast('Your market is open for bets.');
      navigate(`/m/${market.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto flex max-w-xl flex-col gap-5">
      <h1 className="font-display text-5xl leading-none font-extrabold">New market</h1>
      <Card>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-5">
            <div className="grid gap-2">
              <Label htmlFor="q">Question</Label>
              <Textarea
                id="q"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={160}
                rows={2}
                required
                placeholder="Will Sam make it to every leg day this month?"
                className="font-display !text-2xl leading-tight font-bold"
              />
              <p className="text-muted-foreground text-xs">Make it something that ends in a clear yes or no.</p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="d">How it resolves</Label>
              <Textarea id="d" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={1000} rows={3} placeholder="What counts and what doesn’t." />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="c">Betting closes</Label>
              <Input id="c" type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} required />
              <p className="text-muted-foreground text-xs">You call the result once you know it.</p>
            </div>
            {error && <p className="text-destructive text-sm font-medium" role="alert">{error}</p>}
            <Button type="submit" size="lg" disabled={busy}>
              Open market
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  );
}
