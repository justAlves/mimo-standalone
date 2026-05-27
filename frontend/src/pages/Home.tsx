import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { config } from '../config/environment';

interface ServiceStatus {
  name: string;
  url: string;
  status: 'checking' | 'online' | 'offline';
}

const Home: React.FC = () => {
  const [services, setServices] = useState<ServiceStatus[]>([
    { name: 'MediaMTX', url: config.mediamtxApiUrl, status: 'checking' },
    { name: 'Mediasoup', url: config.mediasoupUrl, status: 'checking' },
  ]);

  useEffect(() => {
    const checkService = async (index: number, url: string) => {
      try {
        const endpoint = index === 0 ? `${url}/v3/paths/list` : `${url}/health`;
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(3000) });
        setServices(prev => {
          const next = [...prev];
          next[index] = { ...next[index], status: response.ok ? 'online' : 'offline' };
          return next;
        });
      } catch {
        setServices(prev => {
          const next = [...prev];
          next[index] = { ...next[index], status: 'offline' };
          return next;
        });
      }
    };

    services.forEach((svc, i) => checkService(i, svc.url));
    const interval = setInterval(() => {
      services.forEach((svc, i) => checkService(i, svc.url));
    }, 10000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="p-6">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-white">MIMO Standalone</h1>
        <p className="text-gray-400 mt-2">
          WebRTC reference application for camera feeds and video conferencing.
        </p>
      </div>

      {/* Service Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        {services.map((svc) => (
          <div key={svc.name} className="bg-gray-800 rounded-lg p-4 border border-gray-700">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-white font-medium">{svc.name}</h3>
                <p className="text-gray-500 text-xs mt-1">{svc.url}</p>
              </div>
              <div className="flex items-center space-x-2">
                <div className={`w-2.5 h-2.5 rounded-full ${
                  svc.status === 'online' ? 'bg-green-500' :
                  svc.status === 'offline' ? 'bg-red-500' :
                  'bg-yellow-500 animate-pulse'
                }`} />
                <span className={`text-sm capitalize ${
                  svc.status === 'online' ? 'text-green-400' :
                  svc.status === 'offline' ? 'text-red-400' :
                  'text-yellow-400'
                }`}>
                  {svc.status}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Feature Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Link to="/feeds" className="block bg-gray-800 rounded-xl p-6 border border-gray-700 hover:border-blue-500 transition-colors group">
          <div className="w-12 h-12 bg-blue-600/20 rounded-lg flex items-center justify-center mb-4">
            <svg className="w-6 h-6 text-blue-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z" />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-white group-hover:text-blue-400 transition-colors">Camera Feeds</h2>
          <p className="text-gray-400 mt-2 text-sm">
            View live camera streams via WebRTC (WHEP) or HLS from MediaMTX.
            Push RTMP streams and watch them in real-time.
          </p>
        </Link>

        <Link to="/conference" className="block bg-gray-800 rounded-xl p-6 border border-gray-700 hover:border-green-500 transition-colors group">
          <div className="w-12 h-12 bg-green-600/20 rounded-lg flex items-center justify-center mb-4">
            <svg className="w-6 h-6 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-white group-hover:text-green-400 transition-colors">Video Conference</h2>
          <p className="text-gray-400 mt-2 text-sm">
            Multi-participant video conferencing powered by Mediasoup SFU.
            Join a room, share your camera, and collaborate in real-time.
          </p>
        </Link>

        <Link to="/notifications/preferences" className="block bg-gray-800 rounded-xl p-6 border border-gray-700 hover:border-amber-500 transition-colors group">
          <div className="w-12 h-12 bg-amber-600/20 rounded-lg flex items-center justify-center mb-4">
            <svg className="w-6 h-6 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-4l-4 4v-4z" />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-white group-hover:text-amber-400 transition-colors">WhatsApp Notifications</h2>
          <p className="text-gray-400 mt-2 text-sm">
            Faça login com Google, edite preferências do contrato PT-BR e use a sandbox manual para invites, reminders, starting e cancelled.
          </p>
        </Link>
      </div>

      {/* Quick Start */}
      <div className="mt-8 bg-gray-800 rounded-xl p-6 border border-gray-700">
        <h3 className="text-white font-semibold mb-3">Quick Start</h3>
        <div className="space-y-2 text-sm text-gray-300 font-mono">
          <p className="text-gray-500"># Start services</p>
          <p>docker-compose up -d</p>
          <p className="text-gray-500 mt-3"># Push a test stream</p>
          <p>ffmpeg -re -f lavfi -i testsrc=size=1280x720:rate=30 \</p>
          <p className="pl-4">-f lavfi -i sine=frequency=1000:sample_rate=44100 \</p>
          <p className="pl-4">-c:v libx264 -preset ultrafast -c:a aac \</p>
          <p className="pl-4">-f flv rtmp://localhost:1935/test-camera-1</p>
        </div>
      </div>
    </div>
  );
};

export default Home;
