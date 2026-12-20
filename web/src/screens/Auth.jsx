import { useState } from 'react';
import { api } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';

export function AuthScreen({ onSignedIn }) {
  const [tab, setTab] = useState('signup');
  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <div>
        <div className="wordmark font-display mb-10 inline-block text-4xl leading-none font-extrabold italic">fitbet</div>
        <h1 className="font-display text-[clamp(3.5rem,16vw,5.5rem)] leading-[0.88] font-extrabold tracking-tight">Bet reps, not money.</h1>
        <p className="text-muted-foreground mt-3 text-lg">
          Pick a side on a yes or no question and stake push-ups, pull-ups or burpees. If you’re wrong, you pay up on video.
        </p>
      </div>
      <Card>
        <Tabs value={tab} onValueChange={setTab}>
          <CardHeader>
            <TabsList className="w-full">
              <TabsTrigger value="signup">Create account</TabsTrigger>
              <TabsTrigger value="signin">Sign in</TabsTrigger>
            </TabsList>
          </CardHeader>
          <CardContent>
            <TabsContent value="signup">
              <AuthForm mode="signup" onSignedIn={onSignedIn} />
            </TabsContent>
            <TabsContent value="signin">
              <AuthForm mode="signin" onSignedIn={onSignedIn} />
            </TabsContent>
          </CardContent>
        </Tabs>
      </Card>
    </div>
  );
}

function AuthForm({ mode, onSignedIn }) {
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signup = mode === 'signup';

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { user } = signup ? await api.signUp(handle, name, passcode) : await api.signIn(handle, passcode);
      onSignedIn(user);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid gap-2">
        <Label htmlFor={`${mode}-handle`}>Username</Label>
        <Input id={`${mode}-handle`} value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="e.g. maya_lifts" required />
      </div>
      {signup && (
        <div className="grid gap-2">
          <Label htmlFor="signup-name">Name</Label>
          <Input id="signup-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="nickname" placeholder="What friends call you" />
        </div>
      )}
      <div className="grid gap-2">
        <Label htmlFor={`${mode}-pass`}>Passcode</Label>
        <Input
          id={`${mode}-pass`}
          type="password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          autoComplete={signup ? 'new-password' : 'current-password'}
          minLength={signup ? 6 : undefined}
          required
        />
        {signup && <p className="text-muted-foreground text-xs">At least 6 characters. There’s no email reset, so pick one you’ll remember.</p>}
      </div>
      {error && <p className="text-destructive text-sm font-medium" role="alert">{error}</p>}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? 'One moment…' : signup ? 'Create account' : 'Sign in'}
      </Button>
    </form>
  );
}
