import { ArrowRight, CircleHelp, Eye, EyeOff, Loader2, Lock, User } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Logo } from '../components/Layout';
import { ErrorBox } from '../components/ui';
import { useAuth } from '../lib/auth';
import './Login.css';

export default function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={user.role.code === 'COUNTER' ? '/count' : '/'} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) { setError(new Error('Enter your username and password.')); return; }
    setBusy(true);
    setError(null);
    try {
      const u = await login(username.trim(), password, remember);
      nav(u.role.code === 'COUNTER' ? '/count' : '/', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <Backdrop />

      <header className="login-header">
        <Logo className="login-logo" />
        <div className="login-brand">
          <div className="login-brand-name">CPSTL Inventory</div>
          <div className="login-brand-org">Ceylon Petroleum Storage Terminals Ltd</div>
        </div>
      </header>

      <main className="login-main">
        <div className="login-card">
          <div className="login-card-bar" />
          <div className="login-card-body">
            <h1 className="login-title">Welcome back</h1>
            <p className="login-lead">Sign in to continue to the inventory control system.</p>

            <form onSubmit={submit} className="login-form">
              <label className="block">
                <span className="login-label">Username</span>
                <div className="login-field-wrap">
                  <User className="login-field-icon" />
                  <input className="login-field" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter your username" />
                </div>
              </label>
              <label className="block">
                <span className="login-label">Password</span>
                <div className="login-field-wrap">
                  <Lock className="login-field-icon" />
                  <input className="login-field has-toggle" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" />
                  <button type="button" onClick={() => setShow((s) => !s)} className="login-eye" aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                  </button>
                </div>
              </label>

              <label className="login-remember">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Remember me on this device
              </label>

              <ErrorBox error={error} />

              <button type="submit" disabled={busy} className="login-submit">
                {busy ? <Loader2 className="size-5 animate-spin" /> : <>Sign in <ArrowRight className="size-[18px]" /></>}
              </button>
            </form>
          </div>
          <div className="login-help">
            <CircleHelp />
            Need help signing in? Contact the Finance Department.
          </div>
        </div>
      </main>

      <footer className="login-footer">
        <span>© Ceylon Petroleum Storage Terminals Ltd</span>
        <span className="login-footer-note">Authorised staff access only. All activity is recorded.</span>
      </footer>
    </div>
  );
}

/** The background behind the sign-in box. Just decoration. */
function Backdrop() {
  return (
    <div aria-hidden className="login-bg">
      {/* colour wash */}
      <div className="login-bg-wash" />
      <svg className="login-bg-fill" viewBox="0 0 1440 900" preserveAspectRatio="none"><path d="M0 540 L1440 440 L1440 900 L0 900 Z" fill="white" fillOpacity="0.92" /><path d="M0 470 L1440 380 L1440 440 L0 540 Z" fill="#fdecea" fillOpacity="0.55" /></svg>

      {/* dot grid */}
      <div className="login-bg-dots" />

      {/* contour lines */}
      <svg className="login-bg-lines" viewBox="0 0 1440 520" preserveAspectRatio="none" fill="none">
        {Array.from({ length: 9 }, (_, i) => (
          <path key={`l${i}`} d={`M-20 ${250 + i * 9} C 220 ${170 + i * 10}, 420 ${330 + i * 6}, 760 ${300 + i * 7}`} stroke="white" strokeOpacity={0.55 - i * 0.04} strokeWidth="1.2" />
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <path key={`r${i}`} d={`M 900 ${260 + i * 9} C 1080 ${120 + i * 9}, 1280 ${110 + i * 8}, 1460 ${150 + i * 10}`} stroke="white" strokeOpacity={0.6 - i * 0.05} strokeWidth="1.2" />
        ))}
        <path d="M-20 430 C 300 330, 640 420, 980 340 C 1180 295, 1330 300, 1460 260 L1460 520 L-20 520 Z" fill="white" fillOpacity="0.35" />
      </svg>

      {/* emblem watermark */}
      <img src="/cpstl-logo.png" alt="" className="login-bg-emblem" draggable={false} />
    </div>
  );
}