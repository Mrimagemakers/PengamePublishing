import { useEffect, useState } from 'react';
import { Mail, LogOut, Link2, CheckCircle2 } from 'lucide-react';
import { CONTACT_EMAIL } from '@/data/gamePass';
import { auth, apiUrl } from '@/lib/gamepass';
import './gamepass.css';

// /link?code=K7Q4MX
// Like signing in a TV app: a game (on a Meta Quest, phone or computer) shows a six-character code.
// The player signs in here (Supabase email link) and enters it; the access server links that game
// to this account. The owner account unlocks everything in the game.
const tidy = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const pretty = (v) => (v.length > 3 ? `${v.slice(0, 3)}-${v.slice(3)}` : v);

export default function DeviceLink() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState(() => tidy(new URLSearchParams(window.location.search).get('code') || ''));
  const [state, setState] = useState({ phase: 'idle' }); // idle | sending | sent | linking | done | error

  useEffect(() => {
    if (!auth) { setReady(true); return undefined; }
    auth.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = auth.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  const sendLink = async (e) => {
    e.preventDefault();
    setState({ phase: 'sending' });
    const back = `${window.location.origin}/link${code ? `?code=${code}` : ''}`;
    const { error } = await auth.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: back } });
    setState(error ? { phase: 'error', message: error.message } : { phase: 'sent' });
  };

  const link = async (e) => {
    e.preventDefault();
    if (code.length !== 6) { setState({ phase: 'error', message: 'Enter all six characters of the code shown in the game.' }); return; }
    setState({ phase: 'linking' });
    try {
      const r = await fetch(`${apiUrl.replace(/\/$/, '')}/pair/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ code }) });
      const v = await r.json();
      if (!r.ok) throw new Error(v.error || 'Something went wrong. Please try again.');
      setState({ phase: 'done', owner: v.owner });
    } catch (err) { setState({ phase: 'error', message: err.message }); }
  };

  if (!ready) return <div className="gp"><section className="gp-section gp-play"><p className="gp-lead" role="status">Loading…</p></section></div>;
  if (!auth || !apiUrl) return <div className="gp"><section className="gp-section gp-play"><h1>Link a device</h1><p className="gp-lead">Sign-in is being connected. Please check back soon.</p></section></div>;

  return <div className="gp"><section className="gp-section gp-play" aria-labelledby="link-title">
    <p className="gp-eyebrow"><span /> PENGAME • LINK A DEVICE</p>
    <h1 id="link-title">Sign in your game</h1>

    {!session && state.phase !== 'sent' && <>
      <p className="gp-lead">Your game is showing a six-character code. Sign in here first, then enter it.</p>
      <form className="gp-play-form" onSubmit={sendLink}>
        <label htmlFor="link-email">Email</label>
        <div><input id="link-email" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
          <button className="gp-button" type="submit" disabled={state.phase === 'sending'}><Mail size={18} aria-hidden="true" /> Email me a sign-in link</button></div>
      </form>
      <p className="gp-small">No password needed. Open the link on this phone or computer and you’ll come right back here.</p>
    </>}

    {state.phase === 'sent' && <p className="gp-lead" role="status">Check your inbox for a sign-in link from PenGame. Open it on this device and you’ll come right back here{code ? ' with your code filled in' : ''}.</p>}

    {session && state.phase !== 'done' && <form className="gp-play-form" onSubmit={link}>
      <label htmlFor="link-code">Code from your game</label>
      <div><input id="link-code" inputMode="text" autoCapitalize="characters" autoComplete="one-time-code" spellCheck="false" value={pretty(code)} onChange={e => setCode(tidy(e.target.value))} placeholder="K7Q-4MX" style={{ letterSpacing: '.18em', fontWeight: 800, textTransform: 'uppercase' }} />
        <button className="gp-button" type="submit" disabled={state.phase === 'linking'}><Link2 size={18} aria-hidden="true" /> {state.phase === 'linking' ? 'Linking…' : 'Link this game'}</button></div>
    </form>}

    {state.phase === 'done' && <p className="gp-lead" role="status"><CheckCircle2 size={22} aria-hidden="true" /> {state.owner
      ? 'Linked with the owner account. Everything in the game is unlocking now; look back at your headset or screen.'
      : 'Linked. Your game is signed in to this account.'}</p>}

    {state.phase === 'error' && <p className="gp-lead" role="alert">{state.message}</p>}

    {session && <p className="gp-small">Signed in as {session.user.email}. <button type="button" className="gp-card-link gp-quiet" onClick={() => { auth.auth.signOut(); setState({ phase: 'idle' }); }}><LogOut size={14} aria-hidden="true" /> Sign out</button></p>}
    <p className="gp-small">Codes last 10 minutes. Help: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
  </section></div>;
}
