import { useEffect, useState } from 'react';
import { Dumbbell, ReceiptText, CirclePlus, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { usePath, matchRoute, Link, navigate } from '@/lib/router';
import { initial } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Toaster } from '@/components/ui/sonner';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { AuthScreen } from '@/screens/Auth';
import { MarketsScreen } from '@/screens/Markets';
import { MarketScreen } from '@/screens/Market';
import { NewMarketScreen } from '@/screens/NewMarket';
import { LedgerScreen } from '@/screens/Ledger';
import { DebtScreen } from '@/screens/Debt';
import { Empty } from '@/components/Empty';

export default function App() {
  const [me, setMe] = useState(undefined);
  const path = usePath();
  const [route, params] = matchRoute(path);

  useEffect(() => {
    api
      .me()
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    const off = () => toast('You’re offline. Fitbet will catch up when you reconnect.');
    addEventListener('offline', off);
    return () => removeEventListener('offline', off);
  }, []);

  if (me === undefined) return <div className="min-h-dvh" />;
  if (!me) {
    return (
      <>
        <AuthScreen onSignedIn={setMe} />
        <Toaster />
      </>
    );
  }

  const signOut = async () => {
    await api.signOut().catch(() => {});
    setMe(null);
    navigate('/', { replace: true });
  };

  const tab = route === 'ledger' || route === 'debt' ? 'ledger' : route === 'new' ? 'new' : 'markets';
  let screen;
  if (route === 'markets' || route === 'settled') screen = <MarketsScreen filter={route === 'settled' ? 'settled' : 'open'} />;
  else if (route === 'market') screen = <MarketScreen id={params[0]} me={me} />;
  else if (route === 'new') screen = <NewMarketScreen />;
  else if (route === 'ledger') screen = <LedgerScreen me={me} />;
  else if (route === 'debt') screen = <DebtScreen id={params[0]} me={me} />;
  else screen = <Empty title="That page doesn’t exist" action={<Button asChild><Link to="/">Go to markets</Link></Button>} />;

  return (
    <div className="min-h-dvh">
      <header className="pt-safe sticky top-0 z-40 px-3 pt-3">
        <div className="glass-strong mx-auto flex h-14 max-w-5xl items-center gap-4 rounded-full pr-2 pl-5">
          <Link to="/" className="wordmark font-display text-3xl leading-none font-extrabold italic" aria-label="Fitbet home">
            fitbet
          </Link>
          <nav className="ml-auto hidden items-center gap-1 sm:flex" aria-label="Main">
            <NavLink to="/" active={tab === 'markets'}>Markets</NavLink>
            <NavLink to="/ledger" active={tab === 'ledger'}>Ledger</NavLink>
            <NavLink to="/new" active={tab === 'new'}>New market</NavLink>
          </nav>
          <DropdownMenu>
            <DropdownMenuTrigger className="ml-auto rounded-full sm:ml-0" aria-label="Account">
              <Avatar className="size-10 shadow-[inset_0_1px_0_var(--glass-edge)]">
                <AvatarFallback className="bg-primary text-primary-foreground text-lg">{initial(me.name)}</AvatarFallback>
              </Avatar>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>
                <div className="font-semibold">{me.name}</div>
                <div className="text-muted-foreground text-xs">@{me.handle}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={signOut}>
                <LogOut /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-6 pb-32 sm:pb-12">{screen}</main>

      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 px-4 pb-3 sm:hidden" aria-label="Main">
        <div className="glass-strong mx-auto grid max-w-sm grid-cols-3 gap-1 rounded-full p-1.5">
          <TabLink to="/" active={tab === 'markets'} icon={Dumbbell}>Markets</TabLink>
          <TabLink to="/new" active={tab === 'new'} icon={CirclePlus}>New</TabLink>
          <TabLink to="/ledger" active={tab === 'ledger'} icon={ReceiptText}>Ledger</TabLink>
        </div>
      </nav>
      <Toaster />
    </div>
  );
}

function NavLink({ to, active, children }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn('rounded-full px-4 py-2 text-sm font-semibold transition-all duration-200', active ? 'bg-primary text-primary-foreground shadow-[0_6px_18px_-8px_rgb(0_0_0/0.5)]' : 'text-muted-foreground hover:text-foreground hover:bg-accent')}
    >
      {children}
    </Link>
  );
}

function TabLink({ to, active, icon: Icon, children }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex flex-col items-center gap-0.5 rounded-full py-2 text-[11px] font-semibold transition-all duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]',
        active ? 'bg-primary text-primary-foreground shadow-[0_6px_18px_-8px_rgb(0_0_0/0.5)]' : 'text-muted-foreground active:scale-95'
      )}
    >
      <Icon className={cn('size-5', active && 'stroke-[2.4]')} />
      {children}
    </Link>
  );
}
