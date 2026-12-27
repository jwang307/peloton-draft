import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './contexts/AppContext';
import { Layout } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { LeaguesHubPage } from './pages/LeaguesHubPage';
import { LeagueLobbyPage } from './pages/LeagueLobbyPage';
import { DraftRoomPage } from './pages/DraftRoomPage';
import { LeagueStandingsPage } from './pages/LeagueStandingsPage';
import { TeamDetailPage } from './pages/TeamDetailPage';
import { RidersExplorerPage } from './pages/RidersExplorerPage';

function AppRoutes() {
  const { user, loadingAuth } = useApp();

  if (loadingAuth) {
    return (
      <div className="min-h-screen bg-[#FAF9F6] flex items-center justify-center">
        <div className="text-sm text-[#6B6860] animate-pulse">Loading Peloton Draft...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<AuthPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/leagues" element={<LeaguesHubPage />} />
        <Route path="/leagues/:leagueId/lobby" element={<LeagueLobbyPage />} />
        <Route path="/leagues/:leagueId/draft" element={<DraftRoomPage />} />
        <Route path="/leagues/:leagueId" element={<LeagueStandingsPage />} />
        <Route path="/leagues/:leagueId/teams/:teamId" element={<TeamDetailPage />} />
        <Route path="/riders" element={<RidersExplorerPage />} />
        <Route path="*" element={<Navigate to="/leagues" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <AppProvider>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AppProvider>
  );
}
