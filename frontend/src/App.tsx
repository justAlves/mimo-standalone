import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Navigate, Route, Routes } from 'react-router-dom';
import AuthGate from './components/auth/AuthGate';
import AppShell from './components/layout/AppShell';

const Home = lazy(() => import('./pages/Home'));
const CameraFeeds = lazy(() => import('./pages/CameraFeeds'));
const VideoConference = lazy(() => import('./pages/VideoConference'));
const Login = lazy(() => import('./pages/Login'));
const NotificationPreferences = lazy(() => import('./pages/NotificationPreferences'));
const MeetingNotificationsSandbox = lazy(() => import('./pages/MeetingNotificationsSandbox'));

const Loading = () => (
  <div className="flex items-center justify-center h-64">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500" />
  </div>
);

const App: React.FC = () => {
  return (
    <Router>
      <AppShell>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/feeds" element={<CameraFeeds />} />
            <Route path="/conference" element={<VideoConference />} />
            <Route path="/login" element={<Login />} />
            <Route path="/notifications" element={<AuthGate />}>
              <Route index element={<Navigate to="preferences" replace />} />
              <Route path="preferences" element={<NotificationPreferences />} />
              <Route path="sandbox" element={<MeetingNotificationsSandbox />} />
            </Route>
          </Routes>
        </Suspense>
      </AppShell>
    </Router>
  );
};

export default App;
