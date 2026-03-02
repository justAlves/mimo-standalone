import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import AppShell from './components/layout/AppShell';

const Home = lazy(() => import('./pages/Home'));
const CameraFeeds = lazy(() => import('./pages/CameraFeeds'));
const VideoConference = lazy(() => import('./pages/VideoConference'));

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
          </Routes>
        </Suspense>
      </AppShell>
    </Router>
  );
};

export default App;
