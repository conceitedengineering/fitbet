import { api, ApiError } from './api.js';
import { h, toast, avatar, barbell, when, exerciseSummary, stakeLabel, pct, EXERCISES } from './ui.js';
import { cameraProblem, openCamera, stopStream, Recorder, LiveLink, liveIsSameDevice } from './video.js';
import { projectedReturn, validateStake, repLabel, MAX_REPS } from './shared/core.js';

const view = document.getElementById('view');
const state = { me: null };
let cleanups = [];
const onLeave = (fn) => cleanups.push(fn);

// ---- boot ----------------------------------------------------------------

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
const offline = document.getElementById('offline');
const syncOnline = () => (offline.hidden = navigator.onLine);
addEventListener('online', syncOnline);
addEventListener('offline', syncOnline);
syncOnline();

document.getElementById('me').addEventListener('click', async () => {
  if (!confirm(`Signed in as ${state.me.name}. Switch to someone else?`)) return;
  await api.signOut();
  state.me = null;
  route();
});

addEventListener('hashchange', route);
start();

async function start() {
  try {
    state.me = (await api.me()).user;
  } catch {
    state.me = null;
  }
  route();
}

// ---- routing -------------------------------------------------------------

const routes = [
  [/^\/$/, marketsView, 'markets'],
  [/^\/m\/(\d+)$/, marketView, 'markets'],
  [/^\/new$/, newMarketView, 'new'],
  [/^\/ledger$/, ledgerView, 'ledger'],
  [/^\/o\/(\d+)$/, obligationView, 'ledger'],
];

async function route() {
  cleanups.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
  cleanups = [];

  const path = location.hash.replace(/^#/, '') || '/';
  const me = document.getElementById('me');
  me.hidden = !state.me;
  if (state.me) me.replaceChildren(avatar(state.me.name), h('span', { class: 'me-name' }, state.me.name));
  document.querySelector('.tabs').hidden = !state.me;

  if (!state.me) return render(await signInView());

  const match = routes.find(([re]) => re.test(path));
  const [re, fn, tab] = match || routes[0];
  document.querySelectorAll('.tabs a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.tab === tab));
  document.querySelectorAll('.tabs a[aria-current]').forEach((a) => a.setAttribute('aria-current', 'page'));
  render(h('p', { class: 'loading' }, 'Loading…'));
  try {
    render(await fn(...(path.match(re) || []).slice(1)));
  } catch (err) {
    render(errorView(err));
  }
}

function render(node) {
  view.replaceChildren(node);
  window.scrollTo(0, 0);
}

function errorView(err) {
  if (err instanceof ApiError && err.status === 401) {
    state.me = null;
    route();
  }
  return h(
    'div',
    { class: 'empty' },
    h('h2', {}, err.status === 404 ? 'That page doesn’t exist' : 'This didn’t load'),
    h('p', {}, err.message),
    h('a', { class: 'btn', href: '#/' }, 'Go to markets')
  );
}

// ---- sign in -------------------------------------------------------------

async function signInView() {
  const { users } = await api.users().catch(() => ({ users: [] }));
  const choose = async (handle, name) => {
    try {
      state.me = (await api.signIn(handle, name)).user;
      route();
    } catch (err) {
      toast(err.message);
    }
  };
  const handle = h('input', { type: 'text', id: 'handle', autocomplete: 'username', autocapitalize: 'none', placeholder: 'e.g. sam', required: true });
  const name = h('input', { type: 'text', id: 'name', autocomplete: 'nickname', placeholder: 'What friends call you' });
  return h(
    'section',
    { class: 'signin' },
    h('h1', {}, 'Bet reps, not money.'),
    h('p', { class: 'muted' }, 'Pick a side on a yes or no question and stake push-ups, pull-ups or burpees. If you’re wrong, you pay up on video.'),
    users.length ? h('h2', {}, 'Who are you?') : null,
    users.length
      ? h('div', { class: 'people' }, users.map((u) => h('button', { class: 'person', type: 'button', onclick: () => choose(u.handle) }, avatar(u.name), u.name)))
      : null,
    h(
      'form',
      {
        class: 'form panel',
        onsubmit: (e) => {
          e.preventDefault();
          choose(handle.value, name.value);
        },
      },
      h('h2', {}, users.length ? 'Or join as someone new' : 'Join Fitbet'),
      h('label', { class: 'field', for: 'handle' }, h('span', { class: 'label' }, 'Handle'), handle),
      h('label', { class: 'field', for: 'name' }, h('span', { class: 'label' }, 'Name'), name),
      h('button', { class: 'btn block', type: 'submit' }, 'Join')
    ),
    api.mode === 'local'
      ? [
          h('p', { class: 'hint' }, 'This is the web demo. Everything stays in this browser on this device, and there are no passwords. To play both sides, open a second tab and sign in there as someone else.'),
          h('button', { type: 'button', class: 'btn quiet', onclick: resetDemo }, 'Reset demo data'),
        ]
      : h('p', { class: 'hint' }, 'This build has no passwords. Anyone on your network can pick any name, so keep it among friends.')
  );
}

async function resetDemo() {
  if (!confirm('Reset the demo? This removes every market, bet and video you added in this browser.')) return;
  await api.reset();
  toast('Demo data reset.');
  route();
}

// ---- markets -------------------------------------------------------------

async function marketsView() {
  const filter = sessionStorage.getItem('fitbet.filter') || 'open';
  const { markets } = await api.markets(filter);
  const setFilter = (f) => {
    sessionStorage.setItem('fitbet.filter', f);
    route();
  };
  const list = markets.length
    ? h('ul', { class: 'market-list' }, markets.map((m) => h('li', {}, marketRow(m))))
    : h(
        'div',
        { class: 'empty' },
        h('h2', {}, filter === 'open' ? 'No open markets' : 'Nothing settled yet'),
        h('p', { class: 'muted' }, filter === 'open' ? 'Ask your friends something they can’t agree on.' : 'Settled markets and who owes what show up here.'),
        filter === 'open' ? h('a', { class: 'btn', href: '#/new' }, 'Make a market') : null
      );
  return h(
    'section',
    {},
    h(
      'div',
      { class: 'page-head' },
      h('h1', {}, 'Markets'),
      h(
        'div',
        { class: 'segmented', role: 'group', 'aria-label': 'Show markets' },
        h('button', { type: 'button', 'aria-pressed': String(filter === 'open'), onclick: () => setFilter('open') }, 'Open'),
        h('button', { type: 'button', 'aria-pressed': String(filter === 'settled'), onclick: () => setFilter('settled') }, 'Settled')
      )
    ),
    list
  );
}

function marketRow(m) {
  const meta = [];
  if (m.status === 'open') meta.push(m.bettingOpen ? when(m.closesAt) : 'Betting closed, waiting on a result');
  else if (m.status === 'void') meta.push('Called off');
  meta.push(`${m.pools.yes.bettors + m.pools.no.bettors} ${m.pools.yes.bettors + m.pools.no.bettors === 1 ? 'person' : 'people'} in`);
  return h(
    'a',
    { class: 'market-row', href: `#/m/${m.id}` },
    h('h2', {}, m.question),
    m.status === 'resolved'
      ? h('p', { class: `outcome-tag ${m.outcome}` }, m.outcome === 'yes' ? 'Resolved yes' : 'Resolved no')
      : null,
    barbell(m.pools),
    h('div', { class: 'market-meta' }, meta.map((t) => h('span', {}, t)))
  );
}

async function marketView(id) {
  const { market: m, bets, obligations } = await api.market(id);
  const mine = bets.filter((b) => b.userId === state.me.id);
  const lockedSide = mine[0]?.side;

  const head = h(
    'header',
    { class: 'market-head' },
    h('a', { class: 'back', href: '#/' }, 'Markets'),
    h('h1', {}, m.question),
    m.details ? h('p', { class: 'details' }, m.details) : null,
    h('p', { class: 'muted small' }, `Made by ${m.creator.name}. `, m.status === 'open' ? `Betting ${when(m.closesAt)}` : resolvedLine(m), '.')
  );

  const left = h(
    'div',
    {},
    h('div', { class: 'panel' }, barbell(m.pools, { big: true }), sidesSummary(m.pools)),
    h('div', { class: 'panel' }, h('h2', {}, bets.length ? `Bets (${bets.length})` : 'No bets yet'), betsList(bets))
  );

  const right = h('div', {});
  if (m.bettingOpen) right.append(betPanel(m, bets, lockedSide));
  else if (m.status === 'open') right.append(h('div', { class: 'panel' }, h('h2', {}, 'Betting is closed'), h('p', { class: 'muted' }, `Waiting for ${m.creator.name} to call the result.`)));
  if (m.status === 'open' && m.createdBy === state.me.id) right.append(resolvePanel(m));
  if (m.status !== 'open') right.append(settlementPanel(m, obligations));

  return h('section', {}, head, h('div', { class: 'market-grid' }, left, right));
}

function resolvedLine(m) {
  if (m.status === 'void') return 'Called off, nobody owes anything';
  return `Resolved ${m.outcome}`;
}

function sidesSummary(pools) {
  return h(
    'div',
    { class: 'market-meta' },
    h('span', {}, `Yes: ${exerciseSummary(pools.yes.byExercise)}`),
    h('span', {}, `No: ${exerciseSummary(pools.no.byExercise)}`)
  );
}

function betsList(bets) {
  if (!bets.length) return h('p', { class: 'muted' }, 'Be the first to put reps on it.');
  return h(
    'ul',
    { class: 'bets' },
    [...bets].reverse().map((b) =>
      h(
        'li',
        {},
        h('span', { class: `side-dot ${b.side}`, title: b.side }),
        h('span', { class: 'who' }, b.userId === state.me.id ? 'You' : b.name, h('span', { class: 'muted' }, ` bet ${b.side}`)),
        h('span', {}, stakeLabel(b.exercise, b.reps))
      )
    )
  );
}

function betPanel(m, bets, lockedSide) {
  const s = { side: lockedSide || 'yes', exercise: 'pushups', reps: 20 };
  const projection = h('p', { class: 'projection' });
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = h('button', { class: 'btn block', type: 'submit' });
  const repsInput = h('input', { type: 'number', inputmode: 'numeric', min: 1, max: MAX_REPS, value: s.reps, 'aria-label': 'Reps' });
  const sideButtons = ['yes', 'no'].map((side) =>
    h(
      'button',
      {
        type: 'button',
        class: side,
        disabled: lockedSide && lockedSide !== side,
        onclick: () => {
          s.side = side;
          sync();
        },
      },
      side === 'yes' ? 'Yes' : 'No',
      h('span', {}, `${pct(side === 'yes' ? m.pools.yesShare : 1 - m.pools.yesShare)} now`)
    )
  );
  const exButtons = Object.entries(EXERCISES).map(([key, ex]) =>
    h('button', { type: 'button', class: 'chip', 'data-ex': key, onclick: () => ((s.exercise = key), sync()) }, ex.label)
  );
  const setReps = (n) => {
    s.reps = Math.max(1, Math.min(MAX_REPS, Math.round(Number(n) || 0)));
    repsInput.value = s.reps;
    sync();
  };
  repsInput.addEventListener('input', () => {
    s.reps = Math.round(Number(repsInput.value) || 0);
    sync();
  });

  function sync() {
    sideButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.classList.contains(s.side))));
    exButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ex === s.exercise)));
    submit.className = `btn block ${s.side}`;
    submit.textContent = `Bet ${s.side} with ${repLabel(s.exercise, s.reps || 0)}`;
    const problem = validateStake(s);
    submit.disabled = !!problem;
    error.textContent = s.reps ? problem || '' : '';
    if (problem) return projection.replaceChildren();
    const win = projectedReturn(bets, s.side, s.exercise, s.reps);
    const other = s.side === 'yes' ? 'no' : 'yes';
    projection.replaceChildren(
      win > 0
        ? h('span', {}, `If ${s.side} wins, the ${other} side owes you about `, h('strong', {}, `${Math.round(win)} push-ups’ worth`), ' of their reps. ')
        : h('span', {}, `Nobody is on ${other} yet. If it stays that way, nobody owes anything. `),
      h('span', {}, `If ${other} wins, you owe ${repLabel(s.exercise, s.reps)}.`)
    );
  }
  sync();

  return h(
    'form',
    {
      class: 'panel form',
      onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        try {
          await api.bet(m.id, s);
          toast(`You bet ${s.side} with ${repLabel(s.exercise, s.reps)}.`);
          route();
        } catch (err) {
          error.textContent = err.message;
          submit.disabled = false;
        }
      },
    },
    h('h2', {}, lockedSide ? `Add to your ${lockedSide} bet` : 'Place a bet'),
    h('div', { class: 'side-picker', role: 'group', 'aria-label': 'Side' }, sideButtons),
    h('div', { class: 'field' }, h('span', { class: 'label' }, 'Exercise'), h('div', { class: 'chips' }, exButtons)),
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'label' }, 'Reps'),
      h(
        'div',
        { class: 'stepper' },
        h('button', { type: 'button', 'aria-label': 'Five fewer', onclick: () => setReps(s.reps - 5) }, '−'),
        repsInput,
        h('button', { type: 'button', 'aria-label': 'Five more', onclick: () => setReps(s.reps + 5) }, '+')
      ),
      h('div', { class: 'quick' }, [10, 25, 50, 100].map((n) => h('button', { type: 'button', class: 'chip', onclick: () => setReps(n) }, String(n))))
    ),
    projection,
    error,
    submit
  );
}

function resolvePanel(m) {
  const call = async (outcome) => {
    const text =
      outcome === 'void'
        ? 'Call this market off? Nobody will owe anything and it can’t be reopened.'
        : `Resolve this market as ${outcome.toUpperCase()}? Everyone on the other side will owe reps, and this can’t be undone.`;
    if (!confirm(text)) return;
    try {
      const { obligations } = await api.resolve(m.id, outcome);
      toast(outcome === 'void' ? 'Market called off.' : `Resolved ${outcome}. ${obligations.length} rep ${obligations.length === 1 ? 'debt' : 'debts'} created.`);
      route();
    } catch (err) {
      toast(err.message);
    }
  };
  return h(
    'div',
    { class: 'panel' },
    h('h2', {}, 'Call the result'),
    h('p', { class: 'muted' }, 'You made this market, so you decide how it ends. Resolving stops betting and sends everyone on the losing side their reps to pay.'),
    h(
      'div',
      { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn yes', onclick: () => call('yes') }, 'Resolve yes'),
      h('button', { type: 'button', class: 'btn no', onclick: () => call('no') }, 'Resolve no'),
      h('button', { type: 'button', class: 'btn quiet', onclick: () => call('void') }, 'Call it off')
    )
  );
}

function settlementPanel(m, obligations) {
  if (m.status === 'void') return h('div', { class: 'panel' }, h('h2', {}, 'Called off'), h('p', { class: 'muted' }, 'Nobody owes anything on this one.'));
  return h(
    'div',
    { class: 'panel' },
    h('h2', {}, 'Who owes what'),
    obligations.length
      ? h(
          'ul',
          { class: 'bets' },
          obligations.map((o) => {
            const involved = o.debtorId === state.me.id || o.creditorId === state.me.id;
            const line = h(
              'span',
              { class: 'who' },
              `${o.debtorId === state.me.id ? 'You' : o.debtorName} owe${o.debtorId === state.me.id ? '' : 's'} ${o.creditorId === state.me.id ? 'you' : o.creditorName} ${repLabel(o.exercise, o.reps)}`
            );
            return h('li', {}, involved ? h('a', { href: `#/o/${o.id}`, class: 'who' }, line) : line, statusChip(o.status));
          })
        )
      : h('p', { class: 'muted' }, 'Everyone was on the same side, so nobody owes anything.')
  );
}

// ---- new market ----------------------------------------------------------

async function newMarketView() {
  const week = new Date(Date.now() + 7 * 86400000);
  week.setMinutes(0, 0, 0);
  const local = new Date(week - week.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const question = h('textarea', { id: 'q', class: 'question-input', rows: 2, maxlength: 160, required: true, placeholder: 'Will Sam make it to every leg day this month?' });
  const details = h('textarea', { id: 'd', rows: 3, maxlength: 1000, placeholder: 'How it resolves, what counts and what doesn’t.' });
  const closes = h('input', { id: 'c', type: 'datetime-local', value: local, required: true });
  const error = h('p', { class: 'error', role: 'alert' });
  return h(
    'section',
    {},
    h('div', { class: 'page-head' }, h('h1', {}, 'New market')),
    h(
      'form',
      {
        class: 'panel form',
        style: 'max-width: 40rem',
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            const { market } = await api.createMarket({
              question: question.value,
              details: details.value,
              closesAt: new Date(closes.value).toISOString(),
            });
            toast('Market is open for bets.');
            location.hash = `#/m/${market.id}`;
          } catch (err) {
            error.textContent = err.message;
          }
        },
      },
      h('label', { class: 'field', for: 'q' }, h('span', { class: 'label' }, 'Question'), question, h('span', { class: 'hint' }, 'Make it something that ends in a clear yes or no.')),
      h('label', { class: 'field', for: 'd' }, h('span', { class: 'label' }, 'How it resolves'), details),
      h('label', { class: 'field', for: 'c' }, h('span', { class: 'label' }, 'Betting closes'), closes, h('span', { class: 'hint' }, 'You call the result once you know it.')),
      error,
      h('button', { class: 'btn block', type: 'submit' }, 'Open market')
    )
  );
}

// ---- ledger --------------------------------------------------------------

function statusChip(status, lastProof) {
  const text =
    status === 'verified' ? 'Paid' : status === 'submitted' ? 'Video in review' : lastProof === 'rejected' ? 'Redo needed' : 'Owed';
  return h('span', { class: `status ${lastProof === 'rejected' && status === 'owed' ? 'rejected' : status}` }, text);
}

async function ledgerView() {
  const { obligations, totals } = await api.ledger();
  const me = state.me.id;
  const exercises = Object.keys(totals);
  const tally = exercises.length
    ? h(
        'div',
        { class: 'tally' },
        exercises.map((ex) => {
          const t = totals[ex];
          return h(
            'div',
            { class: 'tally-item' },
            h('h3', {}, EXERCISES[ex]?.label || ex),
            h('div', { class: 'tally-line' }, 'You owe', h('b', {}, t.iOwe)),
            h('div', { class: 'tally-line' }, 'Owed to you', h('b', {}, t.owedToMe)),
            h('div', { class: 'tally-line' }, 'Paid and received', h('span', {}, `${t.paid} / ${t.received}`))
          );
        })
      )
    : null;

  const row = (o) => {
    const iOwe = o.debtorId === me;
    return h(
      'li',
      {},
      h(
        'a',
        { href: `#/o/${o.id}` },
        h('span', { class: 'owed-reps' }, o.reps),
        h(
          'span',
          { class: 'owed-body' },
          h('span', { class: 'line' }, iOwe ? `${EXERCISES[o.exercise].label} you owe ${o.creditorName}` : `${EXERCISES[o.exercise].label} ${o.debtorName} owes you`),
          h('span', { class: 'sub', style: 'display:block' }, o.question)
        ),
        statusChip(o.status, o.lastProofStatus)
      )
    );
  };
  const open = obligations.filter((o) => o.status !== 'verified');
  const done = obligations.filter((o) => o.status === 'verified');
  return h(
    'section',
    {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Ledger')),
    tally,
    obligations.length
      ? [
          h('h2', { style: 'margin-bottom:.75rem' }, open.length ? 'Still to settle' : 'All settled'),
          open.length ? h('ul', { class: 'owed-list' }, open.map(row)) : h('p', { class: 'muted' }, 'Nobody owes anybody right now.'),
          done.length ? [h('h2', { style: 'margin:2rem 0 .75rem' }, 'Paid'), h('ul', { class: 'owed-list' }, done.map(row))] : null,
        ]
      : h('div', { class: 'empty' }, h('h2', {}, 'No reps owed yet'), h('p', { class: 'muted' }, 'When a market you bet on resolves, the reps you owe or are owed land here.'), h('a', { class: 'btn', href: '#/' }, 'Find a market'))
  );
}

// ---- paying up and reviewing ---------------------------------------------

async function obligationView(id) {
  const { obligation: o, live } = await api.obligation(id);
  const iOwe = o.debtor.id === state.me.id;
  const other = iOwe ? o.creditor.name : o.debtor.name;
  const latest = o.proofs[0];
  const reload = () => route();

  const head = h(
    'header',
    { class: 'debt-head' },
    h('a', { class: 'back', href: '#/ledger' }, 'Ledger'),
    h('span', { class: 'big-reps' }, o.reps),
    h('div', { class: 'what' }, iOwe ? `${EXERCISES[o.exercise].label} you owe ${other}` : `${EXERCISES[o.exercise].label} ${other} owes you`),
    h('p', { class: 'muted' }, 'From ', h('a', { href: `#/m/${o.marketId}` }, o.question), ' ', statusChip(o.status, latest?.status))
  );

  const body = h('div', {});
  if (o.status === 'verified') {
    body.append(h('div', { class: 'panel' }, h('h2', {}, iOwe ? 'Paid in full' : `${other} paid up`), latest ? proofCard(latest) : null));
  } else if (o.status === 'submitted') {
    body.append(iOwe ? h('div', { class: 'panel' }, h('h2', {}, `Waiting for ${other} to review`), proofCard(latest)) : reviewPanel(o, latest, reload));
  } else if (iOwe) {
    if (latest?.status === 'rejected') {
      body.append(h('div', { class: 'panel' }, h('h2', {}, `${other} asked for a redo`), h('p', {}, latest.reviewNote)));
    }
    body.append(payPanel(o, other, reload));
  } else {
    body.append(watchPanel(o, other, live, reload));
  }
  if (o.proofs.length > 1) {
    body.append(h('div', { class: 'panel' }, h('h2', {}, 'Earlier videos'), o.proofs.slice(1).map(proofCard)));
  }
  return h('section', { style: 'max-width: 44rem; margin: 0 auto' }, head, body);
}

function proofCard(p) {
  const kind = { recorded: 'Recorded in Fitbet', upload: 'Uploaded clip', live: 'Recorded during a live session' }[p.kind];
  return h(
    'div',
    { class: 'proof' },
    p.url ? h('video', { src: p.url, controls: true, playsinline: true, preload: 'metadata' }) : null,
    h('p', { class: 'small muted' }, kind, p.repsCounted != null ? `, ${p.repsCounted} reps counted` : '', '.'),
    p.note ? h('p', {}, p.note) : null,
    p.status === 'rejected' ? h('p', { class: 'error' }, `Rejected: ${p.reviewNote}`) : null
  );
}

function reviewPanel(o, proof, reload) {
  const note = h('textarea', { rows: 2, placeholder: 'What should they redo? Required if you reject.' });
  const decide = async (decision) => {
    try {
      await api.review(proof.id, decision, note.value);
      toast(decision === 'approve' ? `Approved. ${o.debtor.name}’s reps are paid.` : 'Sent back for a redo.');
      reload();
    } catch (err) {
      toast(err.message);
    }
  };
  return h(
    'div',
    { class: 'panel form' },
    h('h2', {}, `Check ${o.debtor.name}’s ${repLabel(o.exercise, o.reps)}`),
    proofCard(proof),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Note'), note),
    h(
      'div',
      { class: 'btn-row' },
      h('button', { type: 'button', class: 'btn paid', onclick: () => decide('approve') }, 'Approve reps'),
      h('button', { type: 'button', class: 'btn quiet', onclick: () => decide('reject') }, 'Ask for a redo')
    )
  );
}

/** The person owed waits here; if the payer goes live, their video appears. */
function watchPanel(o, other, live, reload) {
  const video = h('video', { autoplay: true, playsinline: true, muted: true });
  const message = h('div', { class: 'stage-message' }, `${other} isn’t live right now. Keep this page open and their camera shows up here when they start.`);
  const count = h('div', { class: 'rec-badge', hidden: true });
  const stage = h('div', { class: 'stage' }, video, message, h('div', { class: 'overlay' }, count));
  let link = null;
  try {
    link = new LiveLink(o.id, 'viewer', {
    onRemoteStream: (stream) => {
      video.srcObject = stream;
      video.play().catch(() => {});
      message.hidden = true;
      count.hidden = false;
      count.textContent = 'Live';
    },
    onPeer: ({ role, online }) => {
      if (role !== 'host') return;
      message.hidden = online;
      message.textContent = online ? '' : `${other} left the live session.`;
      if (!online) count.hidden = true;
    },
    onReps: ({ count: n }) => (count.textContent = `Live, ${n} of ${o.reps}`),
    onProof: () => {
      toast(`${other} sent their video.`);
      reload();
    },
    });
  } catch {
    message.textContent = `${other} hasn’t paid yet. Live viewing isn’t available in this browser, so check back for their video.`;
  }
  onLeave(() => link?.close());
  return h(
    'div',
    { class: 'panel' },
    h('h2', {}, `Waiting for ${other} to pay up`),
    h('p', { class: 'muted' }, `${other} can record a video, upload one, or do the reps live while you watch. You approve them either way.`),
    liveIsSameDevice
      ? h('p', { class: 'small muted' }, `In the web demo, live video works between two tabs on this device. Open another tab, sign in as ${other} and pick Do it live.`)
      : null,
    stage,
    live.hostOnline ? h('p', { class: 'small muted' }, `${other} is connecting now.`) : null
  );
}

function payPanel(o, other, reload) {
  const problem = cameraProblem();
  let mode = problem ? 'upload' : 'record';
  const area = h('div', {});
  const tabs = [
    ['record', 'Record'],
    ['upload', 'Upload a clip'],
    ['live', 'Do it live'],
  ].map(([key, label]) =>
    h('button', { type: 'button', 'aria-pressed': String(key === mode), onclick: () => ((mode = key), show()) }, label)
  );
  let teardown = () => {};
  function show() {
    teardown();
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(['record', 'upload', 'live'][i] === mode)));
    const built = mode === 'upload' ? uploadFlow(o, reload) : cameraFlow(o, other, mode === 'live', reload);
    teardown = built.teardown || (() => {});
    area.replaceChildren(built.node);
  }
  onLeave(() => teardown());
  show();
  return h(
    'div',
    { class: 'panel' },
    h('h2', {}, `Pay ${other} ${repLabel(o.exercise, o.reps)}`),
    h('div', { class: 'segmented', role: 'group', 'aria-label': 'How to send proof', style: 'margin-bottom:1rem' }, tabs),
    problem && mode !== 'upload' ? h('p', { class: 'error' }, problem) : null,
    area
  );
}

/** Record in the browser, either alone or live with the other person watching. */
function cameraFlow(o, other, isLive, reload) {
  const problem = cameraProblem();
  if (problem) return { node: h('p', { class: 'error' }, problem) };

  let stream = null;
  let recorder = null;
  let link = null;
  let facing = 'user';
  let count = 0;
  let timer = null;
  let blob = null;

  const video = h('video', { autoplay: true, playsinline: true, muted: true, class: 'mirror' });
  const badge = h('div', { class: 'rec-badge', hidden: true });
  const liveHint = liveIsSameDevice
    ? `In the web demo, ${other} watches from another tab on this device: open one, sign in as ${other} and open this debt from the ledger. The session is recorded too, so they approve it afterwards.`
    : `Go live and ${other} can watch from their ledger. The session is recorded too, so they can approve it afterwards.`;
  const message = h('div', { class: 'stage-message' }, isLive ? liveHint : 'Set your phone where it can see your whole body, then turn the camera on.');
  const stage = h('div', { class: 'stage' }, video, message, h('div', { class: 'overlay' }, badge));
  const counter = h('button', { type: 'button', class: 'counter', hidden: true, onclick: () => tap() });
  const controls = h('div', { class: 'btn-row' });
  const peerLine = h('p', { class: 'small muted' });
  const note = h('textarea', { rows: 2, placeholder: 'Anything they should know? Optional.' });
  const node = h('div', { class: 'form' }, stage, counter, h('div', { style: 'height:.75rem' }), controls, peerLine);

  const renderCounter = () => {
    counter.replaceChildren(String(count), h('small', {}, count >= o.reps ? `of ${o.reps}, that’s all of them` : `of ${o.reps}, tap after each rep`));
    counter.classList.toggle('done', count >= o.reps);
  };
  const tap = () => {
    count += 1;
    renderCounter();
    navigator.vibrate?.(12);
    link?.sendReps(count);
  };

  async function cameraOn() {
    try {
      stream = await openCamera(facing);
    } catch (err) {
      message.textContent = err.message;
      return;
    }
    video.srcObject = stream;
    video.classList.toggle('mirror', facing === 'user');
    message.hidden = true;
    if (isLive) {
      link = new LiveLink(o.id, 'host', {
        onPeer: ({ role, online }) => {
          if (role === 'viewer') peerLine.textContent = online ? `${other} is watching.` : `Waiting for ${other} to open the live view.`;
        },
        onReview: () => reload(),
      });
      link.share(stream);
      peerLine.textContent = `Waiting for ${other} to open the live view.`;
    }
    idle();
  }

  async function flip() {
    facing = facing === 'user' ? 'environment' : 'user';
    stopStream(stream);
    link?.close();
    link = null;
    await cameraOn();
  }

  function idle() {
    controls.replaceChildren(
      h('button', { type: 'button', class: 'btn no', onclick: startRecording }, isLive ? 'Go live and start' : 'Start recording'),
      h('button', { type: 'button', class: 'btn quiet', onclick: flip }, 'Switch camera')
    );
  }

  function startRecording() {
    recorder = new Recorder(stream);
    recorder.start();
    count = 0;
    renderCounter();
    counter.hidden = false;
    badge.hidden = false;
    const tick = () => {
      const s = Math.floor((Date.now() - recorder.startedAt) / 1000);
      badge.textContent = `${isLive ? 'Live' : 'Recording'} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    tick();
    timer = setInterval(tick, 500);
    controls.replaceChildren(h('button', { type: 'button', class: 'btn', onclick: stopRecording }, isLive ? 'Finish' : 'Stop recording'));
  }

  async function stopRecording() {
    clearInterval(timer);
    blob = await recorder.stop();
    badge.hidden = true;
    counter.hidden = true;
    if (!isLive) {
      stopStream(stream);
      stream = null;
      video.srcObject = null;
      video.classList.remove('mirror');
      video.src = URL.createObjectURL(blob);
      video.muted = false;
      video.controls = true;
      video.loop = false;
    }
    controls.replaceChildren(
      h('div', { style: 'width:100%' }, h('p', {}, `You counted ${count} of ${o.reps}.`), h('label', { class: 'field' }, h('span', { class: 'label' }, 'Note'), note)),
      h('button', { type: 'button', class: 'btn paid', onclick: send }, `Send to ${other}`),
      h('button', { type: 'button', class: 'btn quiet', onclick: redo }, isLive ? 'Start over' : 'Record again')
    );
  }

  async function redo() {
    blob = null;
    if (!stream) {
      video.removeAttribute('src');
      video.controls = false;
      video.muted = true;
      await cameraOn();
    } else idle();
  }

  async function send(e) {
    e.target.disabled = true;
    e.target.textContent = 'Sending…';
    try {
      await api.sendProof(o.id, blob, { kind: isLive ? 'live' : 'recorded', repsCounted: count, note: note.value });
      toast(`Sent. ${other} will review it.`);
      reload();
    } catch (err) {
      toast(err.message);
      e.target.disabled = false;
      e.target.textContent = `Send to ${other}`;
    }
  }

  controls.replaceChildren(h('button', { type: 'button', class: 'btn', onclick: cameraOn }, 'Turn on camera'));
  return {
    node,
    teardown: () => {
      clearInterval(timer);
      stopStream(stream);
      link?.close();
    },
  };
}

function uploadFlow(o, reload) {
  let file = null;
  const preview = h('video', { controls: true, playsinline: true, hidden: true, style: 'width:100%;border-radius:12px;margin-bottom:1rem;background:#22252a' });
  const input = h('input', {
    type: 'file',
    accept: 'video/*',
    id: 'clip',
    onchange: () => {
      file = input.files[0] || null;
      if (!file) return;
      if (file.size > 200 * 1024 * 1024) {
        toast('That clip is over 200 MB. Trim it and try again.');
        file = null;
        return;
      }
      preview.src = URL.createObjectURL(file);
      preview.hidden = false;
      send.disabled = false;
    },
  });
  const counted = h('input', { type: 'number', inputmode: 'numeric', min: 0, value: o.reps, id: 'counted', style: 'max-width:8rem' });
  const note = h('textarea', { rows: 2, placeholder: 'Anything they should know? Optional.' });
  const send = h('button', { type: 'submit', class: 'btn paid block', disabled: true }, 'Send clip for review');
  return {
    node: h(
      'form',
      {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          send.disabled = true;
          send.textContent = 'Sending…';
          try {
            await api.sendProof(o.id, file, { kind: 'upload', repsCounted: Number(counted.value), note: note.value });
            toast('Sent for review.');
            reload();
          } catch (err) {
            toast(err.message);
            send.disabled = false;
            send.textContent = 'Send clip for review';
          }
        },
      },
      h('label', { class: 'field', for: 'clip' }, h('span', { class: 'label' }, 'Video'), input, h('span', { class: 'hint' }, 'Any video up to 200 MB. On a phone you can pick from your library or film it now.')),
      preview,
      h('label', { class: 'field', for: 'counted' }, h('span', { class: 'label' }, 'Reps in the clip'), counted),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Note'), note),
      send
    ),
  };
}
