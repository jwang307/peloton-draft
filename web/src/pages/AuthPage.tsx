import { useState, type FormEvent } from 'react';
import { Bike, CheckCircle2 } from 'lucide-react';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';

export function AuthPage() {
  const { backendMode, refreshUser } = useApp();
  const [authTab, setAuthTab] = useState<'signin' | 'signup' | 'magic'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      if (authTab === 'signin') {
        await backend.signInWithPassword(email, password);
        await refreshUser();
      } else if (authTab === 'signup') {
        await backend.signUpWithPassword(email, password, displayName);
        await refreshUser();
      } else {
        await backend.signInWithMagicLink(email);
        if (backendMode === 'supabase') {
          setNotice('Sign-in link sent to your email.');
        } else {
          await refreshUser();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickDemoLogin(demoEmail: string) {
    setError(null);
    setSubmitting(true);
    try {
      await backend.signInWithPassword(demoEmail, 'demo1234');
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] flex flex-col">
      <div className="uci-rainbow-bar h-1 w-full shrink-0" />

      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center px-4 py-12">
        <div className="mb-8 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[#141413] text-white">
            <Bike className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-editorial text-4xl tracking-tight text-[#141413]">
            Peloton Draft
          </h1>
          <p className="mt-1 text-xs uppercase tracking-widest text-[#6B6860]">
            2027 UCI WorldTour
          </p>
        </div>

        <div className="rounded-2xl border border-[#E7E5E0] bg-white p-6">
          <div className="flex rounded-xl bg-[#FAF9F6] p-1 border border-[#E7E5E0]">
            {(
              [
                { id: 'signin', label: 'Sign in' },
                { id: 'signup', label: 'Sign up' },
                { id: 'magic', label: 'Email link' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setAuthTab(t.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-medium transition ${
                  authTab === t.id
                    ? 'bg-white text-[#141413] shadow-xs'
                    : 'text-[#6B6860] hover:text-[#141413]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {authTab === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Patrick"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-sm outline-none focus:border-[#141413] focus:bg-white transition"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#141413] mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-sm outline-none focus:border-[#141413] focus:bg-white transition"
              />
            </div>

            {authTab !== 'magic' && (
              <div>
                <label className="block text-xs font-medium text-[#141413] mb-1">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-sm outline-none focus:border-[#141413] focus:bg-white transition"
                />
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {error}
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#141413] py-2.5 text-sm font-medium text-white hover:bg-stone-800 disabled:opacity-50 transition"
            >
              {authTab === 'signin'
                ? 'Sign in'
                : authTab === 'signup'
                  ? 'Create account'
                  : 'Send sign-in link'}
            </button>
          </form>

          {backendMode === 'demo' && (
            <div className="mt-5 border-t border-[#E7E5E0] pt-4">
              <div className="text-[11px] font-medium text-[#6B6860] mb-2">
                Local demo accounts
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { name: 'Patrick', email: 'patrick@pelotondraft.local' },
                  { name: 'Benji', email: 'benji@pelotondraft.local' },
                ].map((demo) => (
                  <button
                    key={demo.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleQuickDemoLogin(demo.email)}
                    className="rounded-lg border border-[#E7E5E0] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#141413] hover:border-[#141413] transition"
                  >
                    {demo.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
