import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowRight, Bike, CheckCircle2 } from 'lucide-react';
import { backend } from '../lib/api';
import { useApp } from '../contexts/AppContext';
import { formatPoints, getCountryFlag, getTeamColor } from '../lib/riderUtils';
import { RiderAvatar } from '../components/RiderAvatar';

function RevealOnScroll({
  children,
  delayMs = 0,
  className = '',
}: {
  readonly children: ReactNode;
  readonly delayMs?: number;
  readonly className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.16 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`transition-all duration-700 ease-out ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function AuthPage() {
  const { backendMode, riders, refreshUser } = useApp();
  const [authTab, setAuthTab] = useState<'signin' | 'signup' | 'magic'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setScrollY(window.scrollY));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const topPreviewRiders = useMemo(() => riders.slice(0, 4), [riders]);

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

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const parallaxOffset = Math.min(scrollY * 0.14, 90);

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413] flex flex-col">
      <div className="uci-rainbow-bar h-1 w-full fixed top-0 left-0 z-50" />

      {/* Minimal sticky header */}
      <header
        className={`fixed top-1 left-0 right-0 z-40 transition-all duration-300 ${
          scrollY > 24
            ? 'border-b border-[#E7E5E0] bg-[#FAF9F6]/90 backdrop-blur-md'
            : 'bg-transparent'
        }`}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#141413] text-white">
              <Bike className="h-3.5 w-3.5" />
            </div>
            <span className="font-editorial text-xl font-medium text-[#141413]">
              Peloton Draft
            </span>
          </div>

          <div className="flex items-center gap-5 text-xs font-medium">
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="text-[#6B6860] hover:text-[#141413] transition"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('sign-in')}
              className="rounded-lg bg-[#141413] px-3.5 py-1.5 text-white hover:bg-stone-800 transition"
            >
              Sign in
            </button>
          </div>
        </div>
      </header>

      {/* Hero with animated Alpine elevation contour */}
      <section className="relative flex min-h-[88vh] flex-col items-center justify-center overflow-hidden px-4 pt-20 pb-16 sm:px-6">
        {/* Parallax SVG elevation profile */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 420"
          preserveAspectRatio="none"
          style={{ transform: `translateY(${parallaxOffset}px)` }}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] w-full opacity-80"
        >
          <path
            d="M0,360 L120,342 L210,315 L295,330 L410,235 L490,260 L610,145 L690,190 L795,110 L885,175 L985,82 L1075,165 L1180,130 L1290,245 L1380,225 L1440,260"
            fill="none"
            stroke="#DFDCD3"
            strokeWidth="1.5"
            className="animate-contour"
          />
          <path
            d="M0,390 L165,372 L270,348 L370,360 L480,295 L590,312 L710,218 L820,255 L935,172 L1040,240 L1165,205 L1295,290 L1440,310"
            fill="none"
            stroke="#EAE7DF"
            strokeWidth="1.25"
            className="animate-contour-slow"
          />
        </svg>

        <div className="relative z-10 mx-auto max-w-3xl text-center">
          <p className="animate-fade-up font-mono-num text-[11px] uppercase tracking-[0.22em] text-[#6B6860]">
            2027 UCI WorldTour
          </p>

          <h1 className="animate-fade-up-d1 mt-4 font-editorial text-5xl sm:text-7xl font-medium leading-[1.06] text-[#141413]">
            Peloton Draft
          </h1>

          <p className="animate-fade-up-d2 mx-auto mt-5 max-w-lg text-base sm:text-lg leading-relaxed text-[#6B6860]">
            Snake draft 30 WorldTour riders with friends. Highest cumulative 2027 UCI points wins.
          </p>

          <div className="animate-fade-up-d3 mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => scrollToSection('sign-in')}
              className="inline-flex items-center gap-2 rounded-xl bg-[#141413] px-5 py-3 text-sm font-medium text-white hover:bg-stone-800 transition"
            >
              Sign in or create league
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7E5E0] bg-white/80 px-4 py-3 text-sm font-medium text-[#141413] hover:border-stone-400 transition"
            >
              How it works
              <ArrowDown className="h-3.5 w-3.5 text-[#6B6860]" />
            </button>
          </div>

          <div className="animate-fade-up-d3 mt-12 inline-flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t border-[#E7E5E0] pt-5 font-mono-num text-xs text-[#6B6860]">
            <span>{riders.length || 495} WorldTour riders</span>
            <span>·</span>
            <span>18 WorldTeams</span>
            <span>·</span>
            <span>Official UCI DataRide</span>
          </div>
        </div>
      </section>

      {/* Scroll-triggered overview of how the league works */}
      <section
        id="how-it-works"
        className="mx-auto w-full max-w-5xl px-4 py-20 sm:px-6 space-y-20"
      >
        {/* Step 01 */}
        <RevealOnScroll className="grid items-center gap-8 md:grid-cols-12 border-t border-[#E7E5E0] pt-12">
          <div className="md:col-span-5 space-y-2">
            <span className="font-mono-num text-xs text-[#6B6860]">01</span>
            <h2 className="font-editorial text-3xl font-medium text-[#141413]">
              Snake draft up to 30 riders
            </h2>
            <p className="text-sm leading-relaxed text-[#6B6860]">
              Create a private league with an invite code or open a public lobby. Run a live timed
              draft or pick asynchronously across days with automatic snake turn order.
            </p>
          </div>

          <div className="md:col-span-7 rounded-2xl border border-[#E7E5E0] bg-white p-5">
            <div className="space-y-3 font-mono-num text-xs">
              <div className="flex items-center justify-between text-[11px] text-[#6B6860]">
                <span>Round 1</span>
                <span>1 → 2 → 3 → 4</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {['#1 Slot 1', '#2 Slot 2', '#3 Slot 3', '#4 Slot 4'].map((cell, idx) => (
                  <div
                    key={cell}
                    className={`rounded-lg border px-2.5 py-2 text-center ${
                      idx === 0
                        ? 'border-[#141413] bg-[#141413] text-white'
                        : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#141413]'
                    }`}
                  >
                    {cell}
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between text-[11px] text-[#6B6860] pt-1">
                <span>Round 2</span>
                <span>4 → 3 → 2 → 1</span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {['#8 Slot 1', '#7 Slot 2', '#6 Slot 3', '#5 Slot 4'].map((cell, idx) => (
                  <div
                    key={cell}
                    className={`rounded-lg border px-2.5 py-2 text-center ${
                      idx === 3
                        ? 'border-amber-300 bg-amber-50 text-amber-950'
                        : 'border-[#E7E5E0] bg-[#FAF9F6] text-[#6B6860]'
                    }`}
                  >
                    {cell}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </RevealOnScroll>

        {/* Step 02 — Live real UCI DataRide top 4 preview */}
        <RevealOnScroll
          delayMs={80}
          className="grid items-center gap-8 md:grid-cols-12 border-t border-[#E7E5E0] pt-12"
        >
          <div className="md:col-span-5 space-y-2">
            <span className="font-mono-num text-xs text-[#6B6860]">02</span>
            <h2 className="font-editorial text-3xl font-medium text-[#141413]">
              Official UCI DataRide stats
            </h2>
            <p className="text-sm leading-relaxed text-[#6B6860]">
              Every rider profile pulls final 2026 UCI points, official race-by-race totals, age,
              weight, and portraits so you can scout all 18 WorldTeams before picking.
            </p>
          </div>

          <div className="md:col-span-7 rounded-2xl border border-[#E7E5E0] bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E7E5E0] bg-[#FAF9F6] px-4 py-2 text-[11px] text-[#6B6860]">
              <span>2026 final UCI World Ranking (WorldTeams)</span>
              <span className="font-mono-num">dataride.uci.ch</span>
            </div>
            <div className="divide-y divide-[#F0EEE9]">
              {topPreviewRiders.map((r) => {
                const tc = getTeamColor(r.teamCode);
                return (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-4 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-num text-[#6B6860] w-5">#{r.uciRank}</span>
                      <RiderAvatar rider={r} size="sm" />
                      <div className="min-w-0">
                        <div className="font-medium text-[#141413] truncate">
                          {getCountryFlag(r.nationality)} {r.fullName}
                        </div>
                        <span
                          className="inline-block rounded px-1.5 text-[10px] font-semibold border mt-0.5"
                          style={{
                            backgroundColor: tc.bg,
                            color: tc.text,
                            borderColor: tc.border,
                          }}
                        >
                          {r.teamCode}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono-num font-semibold text-[#141413]">
                      {formatPoints(r.uciPointsPrevSeason)} pts
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </RevealOnScroll>

        {/* Step 03 */}
        <RevealOnScroll
          delayMs={120}
          className="grid items-center gap-8 md:grid-cols-12 border-t border-[#E7E5E0] pt-12"
        >
          <div className="md:col-span-5 space-y-2">
            <span className="font-mono-num text-xs text-[#6B6860]">03</span>
            <h2 className="font-editorial text-3xl font-medium text-[#141413]">
              Track 2027 points all year
            </h2>
            <p className="text-sm leading-relaxed text-[#6B6860]">
              Follow cumulative team standings from January through October, race scoring feeds,
              squad contributor charts, and injury reports as WorldTour races unfold.
            </p>
          </div>

          <div className="md:col-span-7 rounded-2xl border border-[#E7E5E0] bg-white p-5">
            <div className="flex items-center justify-between text-[11px] text-[#6B6860] mb-3">
              <span>Cumulative season curve</span>
              <span className="font-mono-num">Jan → Oct 2027</span>
            </div>
            <svg viewBox="0 0 480 120" className="w-full h-28 overflow-visible">
              <line x1="0" y1="108" x2="480" y2="108" stroke="#EFECE6" strokeWidth="1" />
              <line x1="0" y1="60" x2="480" y2="60" stroke="#EFECE6" strokeWidth="1" strokeDasharray="3 3" />
              <path
                d="M8,104 C60,100 110,82 175,68 C240,54 300,32 370,22 C415,16 445,12 472,8"
                fill="none"
                stroke="#141413"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d="M8,104 C70,102 125,86 190,78 C255,69 310,48 380,36 C425,28 450,25 472,22"
                fill="none"
                stroke="#D97706"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M8,104 C80,98 135,92 205,84 C270,76 330,62 395,52 C435,45 455,42 472,38"
                fill="none"
                stroke="#0284C7"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </RevealOnScroll>
      </section>

      {/* Sign In / Sign Up Section */}
      <section
        id="sign-in"
        className="border-t border-[#E7E5E0] bg-white/60 px-4 py-20 sm:px-6"
      >
        <RevealOnScroll className="mx-auto w-full max-w-sm">
          <div className="mb-6 text-center">
            <h2 className="font-editorial text-3xl font-medium text-[#141413]">Sign in</h2>
            <p className="mt-1 text-xs text-[#6B6860]">
              Enter your account to manage leagues and draft teams.
            </p>
          </div>

          <div className="rounded-2xl border border-[#E7E5E0] bg-white p-6 shadow-xs">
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
        </RevealOnScroll>
      </section>
    </div>
  );
}
