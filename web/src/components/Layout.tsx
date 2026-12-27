import { Link, NavLink, Outlet } from 'react-router-dom';
import { Bike, LogOut } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { RiderDrawer } from './RiderDrawer';

export function Layout() {
  const { user, backendMode, dataSource, signOut } = useApp();

  return (
    <div className="min-h-screen bg-[#FAF9F6] text-[#141413] flex flex-col">
      <div className="uci-rainbow-bar h-1 w-full shrink-0" />

      <header className="sticky top-0 z-30 border-b border-[#E7E5E0] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link to="/leagues" className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#141413] text-white">
                <Bike className="h-3.5 w-3.5" />
              </div>
              <span className="font-editorial text-2xl tracking-tight text-[#141413]">
                Peloton Draft
              </span>
            </Link>

            <nav className="flex items-center gap-1">
              <NavLink
                to="/leagues"
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-stone-100 text-[#141413]'
                      : 'text-[#6B6860] hover:text-[#141413]'
                  }`
                }
              >
                Leagues
              </NavLink>
              <NavLink
                to="/riders"
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-stone-100 text-[#141413]'
                      : 'text-[#6B6860] hover:text-[#141413]'
                  }`
                }
              >
                Riders
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {backendMode === 'demo' && (
              <span
                className="hidden sm:inline-block rounded-full border border-[#E7E5E0] bg-[#FAF9F6] px-2.5 py-0.5 text-[11px] font-medium text-[#6B6860]"
                title="Running in browser local storage because Supabase keys are not connected yet"
              >
                Local only
              </span>
            )}

            {user && (
              <div className="flex items-center gap-2.5">
                <span className="hidden sm:inline text-xs font-medium text-[#141413]">
                  {user.displayName}
                </span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E5E0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6B6860] hover:border-stone-300 hover:text-[#141413] transition"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <Outlet />
      </main>

      <footer className="border-t border-[#E7E5E0] bg-white py-4 text-center text-[11px] text-[#6B6860]">
        Data: {dataSource?.rankings ?? 'UCI DataRide (dataride.uci.ch)'}
        {dataSource?.currentRankingDate ? ` (${dataSource.currentRankingDate})` : ''}
        {' · '}
        {dataSource?.biometricsAndPhotos ?? 'Wikipedia API'}
      </footer>

      <RiderDrawer />
    </div>
  );
}
