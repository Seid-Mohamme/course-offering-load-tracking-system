import { useEffect, useState } from 'react';
import { get, send, token } from '../api.js';
import { Icon, ThemeToggle } from '../components/brand.jsx';

const FEATURES = [
  ['book', 'Course interest, then automatic offering for IT, CS and SE'],
  ['load', 'Automatic teaching load and overload calculation'],
  ['rank', 'Fair instructor priority from the last 3 terms'],
  ['file', 'Teaching agreements, grades and payment tracking'],
];

export default function Login({ done, back }) {
  const [v, set] = useState({ username: '', password: '' });
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState([]);
  const [setup, setSetup] = useState(null);
  useEffect(() => { get('/auth/demo').then(setDemo).catch(() => {}); get('/auth/setup').then(setSetup).catch(() => {}); }, []);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { token.set((await send('/auth/login', 'POST', v)).token); done(); } catch (x) { setError(x.message); setBusy(false); }
  };
  if (setup?.needsSetup) return <Setup info={setup} done={done} back={back} />;
  const field = (k) => ({ value: v[k], required: true, onChange: (e) => set({ ...v, [k]: e.target.value }) });
  return (
    <main className="login">
      <section className="hero">
        <div className="uni"><img src="/ddu-logo.png" alt="Dire Dawa University logo" /><div><b>Dire Dawa University</b><span><b>Institute of Technology</b></span><span><br/><b>School Of Computing COALTS</b></span></div></div>
        <h2>Academic load Track, Offering,<em> in transparent</em> and Fair Manner.</h2>
        <p>Offer courses, assign instructors fairly, calculate load and prepare overload, extension and summer agreements, all in one system.</p>
        <ul>{FEATURES.map(([icon, text]) => <li key={text}><i><Icon name={icon} /></i>{text}</li>)}</ul>
        <footer>School of Computing · Course Offering and Academic Load Tracking System</footer>
      </section>
      <section className="side">
        <ThemeToggle />
        <form className="card" onSubmit={submit}>
          <a className="back" href="#" onClick={(e) => { e.preventDefault(); back?.(); }}>← Back to the website</a>
          <h2>Welcome back</h2>
          <p className="muted">Sign in with your department account.</p>
          <label>Email or staff ID<input autoComplete="username" autoCapitalize="none" {...field('username')} /></label>
          <label>Password
            <span className="password"><input type={show ? 'text' : 'password'} autoComplete="current-password" {...field('password')} />
              <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}><Icon name="eye" /></button></span>
          </label>
          {error && <p className="notice bad" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {demo.length === 0 ? <p className="hint">Your account is created by the System Administrator. Use the login you were given.</p> : (
            <div className="hint demo">
              <b>Demo accounts</b><span>For demonstration only. Choose one to fill in the form, then sign in.</span>
              <ul>{demo.map((u) => (
                <li key={u.username}><button type="button" onClick={() => set({ username: u.username, password: u.password })}>
                  <b>{u.username}</b><span>{u.role === 'committee' ? 'offering committee' : u.role === 'admin' ? 'system administrator' : u.role === 'registrar' ? 'registrar' : u.role === 'deputy_director' ? 'deputy scientific director' : u.role === 'director' ? 'scientific director' : u.role.replace('_', ' ')}{u.dept_code && ` · ${u.dept_code}`}</span><code>{u.password}</code></button></li>
              ))}</ul>
            </div>
          )}
          <p className="muted center">Forgot your password? Ask the System Administrator to reset it.</p>
        </form>
      </section>
    </main>
  );
}

function Setup({ info, done, back }) {
  const [v, set] = useState({ full_name: '', username: 'admin', email: '', password: '', confirm: '', setup_key: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const f = (k, type = 'text') => ({ type, value: v[k], required: true, onChange: (e) => set({ ...v, [k]: e.target.value }) });
  const submit = async (e) => {
    e.preventDefault(); setError('');
    if (v.password !== v.confirm) return setError('The two passwords are not the same.');
    setBusy(true);
    try { const { confirm, ...body } = v; token.set((await send('/auth/setup', 'POST', body)).token); done(); } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
    <main className="gate"><div>
      <img src="/ddu-logo.png" alt="" />
      <h1>First-time setup</h1>
      <p className="muted">Create the System Administrator. This account creates every other account. This screen disappears once it is done.</p>
      {!info.keyConfigured && <p className="notice bad">SETUP_KEY is not set on the server. Add SETUP_KEY (8+ characters) to the environment variables, redeploy, then reload this page.</p>}
      <form className="grid" onSubmit={submit}>
        <label>Setup key (SETUP_KEY from your hosting settings)<input autoComplete="off" {...f('setup_key', 'password')} /></label>
        <label>Full name<input {...f('full_name')} /></label>
        <label>Username<input autoCapitalize="none" {...f('username')} /></label>
        <label>Email<input {...f('email', 'email')} /></label>
        <label>Password (10+ characters)<input autoComplete="new-password" minLength={10} {...f('password', 'password')} /></label>
        <label>Repeat password<input autoComplete="new-password" {...f('confirm', 'password')} /></label>
        {error && <p className="notice bad">{error}</p>}
        <button className="primary" disabled={busy || !info.keyConfigured}>{busy ? 'Creating…' : 'Create administrator'}</button>
      </form>
      <p className="muted center"><a href="#" onClick={(e) => { e.preventDefault(); back?.(); }}>← Back to the website</a></p>
    </div></main>
  );
}
