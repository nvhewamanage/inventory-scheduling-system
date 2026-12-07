import { ArrowRight, CircleHelp, Eye, EyeOff, Loader2, Lock, User } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Logo } from '../components/Layout';
import { ErrorBox } from '../components/ui';
import { useAuth } from '../lib/auth';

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

  const field = 'h-12 w-full rounded-xl border border-[#ecdcd0] bg-[#fffaf6] pl-11 text-[15px] text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-400 focus:bg-white focus:ring-4 focus:ring-brand-100';

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-white">
      <Backdrop />

      <header className="relative z-10 flex items-center gap-3 px-6 pt-7 sm:px-14">
        <Logo className="size-12" />
        <div className="leading-tight">
          <div className="text-[16px] font-bold tracking-tight text-zinc-900">CPSTL Inventory</div>
          <div className="text-[13px] text-zinc-600">Ceylon Petroleum Storage Terminals Ltd</div>
        </div>
      </header>

      <main className="relative z-10 flex flex-1 items-start justify-center px-4 pt-[6vh] pb-10">
        <div className="w-full max-w-[452px] overflow-hidden rounded-[20px] bg-white shadow-[0_24px_60px_-12px_rgba(120,53,15,0.22),0_2px_6px_rgba(0,0,0,0.04)] ring-1 ring-[#f1e4da]">
          <div className="h-1.5 bg-gradient-to-r from-[#f8b27a] via-brand-500 to-[#c2410c]" />
          <div className="px-8 pt-8 pb-8 sm:px-10">
            <h1 className="text-[30px] leading-tight font-bold tracking-tight text-zinc-900">Welcome back</h1>
            <p className="mt-1.5 text-[15px] text-zinc-600">Sign in to continue to the inventory control system.</p>

            <form onSubmit={submit} className="mt-8 space-y-5">
              <label className="block">
                <span className="mb-2 block text-[14px] font-semibold text-zinc-900">Username</span>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-zinc-500" />
                  <input className={field} autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter your username" />
                </div>
              </label>
              <label className="block">
                <span className="mb-2 block text-[14px] font-semibold text-zinc-900">Password</span>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-zinc-500" />
                  <input className={`${field} pr-12`} type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Enter your password" />
                  <button type="button" onClick={() => setShow((s) => !s)} className="absolute top-1/2 right-3 -translate-y-1/2 rounded-md p-1.5 text-zinc-500 hover:text-zinc-800" aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                  </button>
                </div>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5 text-[14px] text-zinc-700 select-none">
                <input type="checkbox" className="size-[18px] rounded accent-brand-600" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Remember me on this device
              </label>

              <ErrorBox error={error} />

              <button type="submit" disabled={busy}
                className="flex h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#ea580c] to-[#c2410c] text-[16px] font-semibold text-white shadow-[0_10px_24px_-8px_rgba(194,65,12,0.65)] transition hover:brightness-105 active:translate-y-px disabled:opacity-60 disabled:shadow-none">
                {busy ? <Loader2 className="size-5 animate-spin" /> : <>Sign in <ArrowRight className="size-[18px]" /></>}
              </button>
            </form>
          </div>
          <div className="flex items-start gap-3 border-t border-[#f3e7de] bg-[#fdf6f0] px-8 py-4 text-[14px] text-zinc-600 sm:px-10">
            <CircleHelp className="mt-0.5 size-[18px] shrink-0 text-brand-600" />
            Need help signing in? Contact the Finance Department.
          </div>
        </div>
      </main>

      <footer className="relative z-10 flex flex-col gap-1 px-6 pb-6 text-[13px] text-zinc-500 sm:flex-row sm:justify-between sm:px-14">
        <span>© Ceylon Petroleum Storage Terminals Ltd</span>
        <span>Authorised staff access only. All activity is recorded.</span>
      </footer>
    </div>
  );
}

/** Warm gradient wash, flowing contour lines, dot grid and a faded emblem watermark. Decorative only. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {/* colour wash */}
      <div className="absolute inset-0 bg-[radial-gradient(55%_50%_at_62%_0%,rgba(249,115,22,0.62),transparent_70%),radial-gradient(40%_45%_at_100%_8%,rgba(234,88,12,0.8),transparent_70%),radial-gradient(55%_45%_at_12%_18%,rgba(253,186,140,0.7),transparent_70%),radial-gradient(45%_30%_at_95%_38%,rgba(251,146,120,0.45),transparent_70%),radial-gradient(40%_30%_at_3%_52%,rgba(244,163,190,0.45),transparent_70%)]" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1440 900" preserveAspectRatio="none"><path d="M0 540 L1440 440 L1440 900 L0 900 Z" fill="white" fillOpacity="0.92" /><path d="M0 470 L1440 380 L1440 440 L0 540 Z" fill="#fdeee4" fillOpacity="0.55" /></svg>

      {/* dot grid */}
      <div className="absolute inset-x-0 top-[44%] h-[40%] bg-[radial-gradient(rgba(194,65,12,0.16)_1px,transparent_1.2px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />

      {/* contour lines */}
      <svg className="absolute inset-x-0 top-[6%] h-[60%] w-full" viewBox="0 0 1440 520" preserveAspectRatio="none" fill="none">
        {Array.from({ length: 9 }, (_, i) => (
          <path key={`l${i}`} d={`M-20 ${250 + i * 9} C 220 ${170 + i * 10}, 420 ${330 + i * 6}, 760 ${300 + i * 7}`} stroke="white" strokeOpacity={0.55 - i * 0.04} strokeWidth="1.2" />
        ))}
        {Array.from({ length: 9 }, (_, i) => (
          <path key={`r${i}`} d={`M 900 ${260 + i * 9} C 1080 ${120 + i * 9}, 1280 ${110 + i * 8}, 1460 ${150 + i * 10}`} stroke="white" strokeOpacity={0.6 - i * 0.05} strokeWidth="1.2" />
        ))}
        <path d="M-20 430 C 300 330, 640 420, 980 340 C 1180 295, 1330 300, 1460 260 L1460 520 L-20 520 Z" fill="white" fillOpacity="0.35" />
      </svg>

      {/* emblem watermark */}
      <img src="/cpstl-logo.png" alt="" className="absolute -right-24 -bottom-40 w-[560px] opacity-[0.09] mix-blend-multiply saturate-50" draggable={false} />
    </div>
  );
}
