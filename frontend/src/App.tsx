import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { GoogleOAuthProvider } from "@react-oauth/google";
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
import GameReplayPage from "./Pages/GameReplay";
import PvpPlayPage from "./Pages/PvpPlay";
import ExplorerPage from "./Pages/Explorer";

const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID || "chesscoin-app.apps.googleusercontent.com";

function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Signup />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/signin" element={<Signin />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/forget-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/complete-profile" element={<CompleteProfile />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/home" element={<Dashboard />} />
          <Route path="/tournaments" element={<Tournaments />} />
          <Route path="/leagues" element={<Dashboard />} />
          <Route path="/leaderboard" element={<Dashboard />} />
          <Route path="/messages" element={<Dashboard />} />
          <Route path="/friends" element={<Dashboard />} />
          <Route path="/notifications" element={<Dashboard />} />
          <Route path="/settings" element={<Dashboard />} />
          <Route path="/play" element={<PlayPage />} />
          <Route path="/board" element={<PlayBoardPage />} />
          <Route path="/pvp" element={<PvpPlayPage />} />
          <Route path="/pvp/:gameId" element={<PvpPlayPage />} />
          <Route path="/bots" element={<BotsPage />} />
          <Route path="/explorer" element={<ExplorerPage />} />
          <Route path="/games/:id" element={<GameReplayPage />} />
          <Route path="*" element={<Navigate to="/signup" replace />} />
        </Routes>
      </BrowserRouter>
    </GoogleOAuthProvider>
  );
}

export default App;

