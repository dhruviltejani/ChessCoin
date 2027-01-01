import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { GoogleOAuthProvider } from "@react-oauth/google";
import { QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "./context/AuthProvider";
import RealtimeTournamentSync from "./components/RealtimeTournamentSync";
import { queryClient } from "./lib/queryClient";
import {
  FallbackRedirect,
  ProtectedRoute,
  PublicOnlyRoute,
  TournamentAdminRoute,
} from "./components/auth/RouteGuards";
import Signup from "./Pages/Signup";
import Signin from "./Pages/Signin";
import ForgotPassword from "./Pages/ForgotPassword";
import ResetPassword from "./Pages/ResetPassword";
import CompleteProfile from "./Pages/CompleteProfile";
import Dashboard from "./Pages/Dashboard";
import PlayPage from "./Pages/Play";
import PlayBoardPage from "./Pages/PlayBoard";
import BotsPage from "./Pages/Bots";
import Tournaments from "./Pages/Tournaments";
import LeaguesPage from "./Pages/Leagues";
import LeaderboardPage from "./Pages/Leaderboard";
import ProfilePage from "./Pages/Profile";
import InboxPage from "./Pages/Inbox";
import FriendsPage from "./Pages/Friends";
import MessagesPage from "./Pages/Messages";
import GameReplayPage from "./Pages/GameReplay";
import PvpPlayPage from "./Pages/PvpPlay";
import ExplorerPage from "./Pages/Explorer";
import CreateTournament from "./Pages/admin/CreateTournament";
import ManageTournaments from "./Pages/admin/ManageTournaments";
import TournamentRule from "./Pages/admin/TournamentRule";

const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID || "chesscoin-app.apps.googleusercontent.com";

function PvpLobbyRedirect() {
  const location = useLocation();
  return <Navigate to={`/play${location.search}`} replace state={location.state} />;
}

function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <RealtimeTournamentSync />
          <BrowserRouter>
          <Routes>
            {/* Guest-only auth routes (redirect signed-in players to dashboard or requested page) */}
            <Route element={<PublicOnlyRoute />}>
              <Route path="/" element={<Signin />} />
              <Route path="/signup" element={<Signup />} />
              <Route path="/signin" element={<Signin />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/forget-password" element={<ForgotPassword />} />
              <Route path="/complete-profile" element={<CompleteProfile />} />
            </Route>

            {/* Password reset confirmation link remains accessible with a valid reset token */}
            <Route path="/reset-password" element={<ResetPassword />} />

            {/* Protected Tournament Admin routes */}
            <Route element={<TournamentAdminRoute />}>
              <Route path="/admin" element={<Navigate to="/admin/tournaments/manage" replace />} />
              <Route path="/admin/tournaments" element={<Navigate to="/admin/tournaments/manage" replace />} />
              <Route path="/admin/tournaments/manage" element={<ManageTournaments />} />
              <Route path="/admin/tournaments/create" element={<CreateTournament />} />
              <Route path="/admin/tournaments/rule" element={<TournamentRule />} />
              <Route path="/tournament-admin" element={<Navigate to="/admin/tournaments/manage" replace />} />
            </Route>

            {/* Protected player routes (require verified sign-in) */}
            <Route element={<ProtectedRoute />}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/home" element={<Dashboard />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/players/:handle" element={<ProfilePage />} />
              <Route path="/tournaments" element={<Tournaments />} />
              <Route path="/leagues" element={<LeaguesPage />} />
              <Route path="/leaderboard" element={<LeaderboardPage />} />
              <Route path="/messages" element={<MessagesPage />} />
              <Route path="/friends" element={<FriendsPage />} />
              <Route path="/inbox" element={<InboxPage />} />
              <Route path="/notifications" element={<Navigate to="/inbox" replace />} />
              <Route path="/settings" element={<Dashboard />} />
              <Route path="/play" element={<PlayPage />} />
              <Route path="/board" element={<PlayBoardPage />} />
              <Route path="/pvp" element={<PvpLobbyRedirect />} />
              <Route path="/pvp/:gameId" element={<PvpPlayPage />} />
              <Route path="/bots" element={<BotsPage />} />
              <Route path="/explorer" element={<ExplorerPage />} />
              <Route path="/games/:id" element={<GameReplayPage />} />
            </Route>

            <Route path="*" element={<FallbackRedirect />} />
          </Routes>
          </BrowserRouter>
        </AuthProvider>
      </QueryClientProvider>
    </GoogleOAuthProvider>
  );
}

export default App;
