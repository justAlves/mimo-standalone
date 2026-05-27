import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import UserMenu from '../auth/UserMenu';

interface AppShellProps {
  children: React.ReactNode;
}

const navItems = [
  { path: '/', label: 'Home' },
  { path: '/feeds', label: 'Camera Feeds' },
  { path: '/conference', label: 'Video Conference' },
  { path: '/notifications/preferences', label: 'WhatsApp Preferences' },
  { path: '/notifications/sandbox', label: 'WhatsApp Sandbox' },
];

function isActivePath(currentPath: string, itemPath: string) {
  if (itemPath.startsWith('/notifications/')) {
    return currentPath.startsWith(itemPath);
  }

  return currentPath === itemPath;
}

const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const location = useLocation();

  return (
    <div className="min-h-screen bg-gray-900">
      {/* Top Navigation */}
      <nav className="bg-gray-800 border-b border-gray-700">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center space-x-8">
              {/* Logo */}
              <Link to="/" className="flex items-center space-x-2">
                <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
                  <span className="text-white font-bold text-sm">M</span>
                </div>
                <span className="text-white font-semibold text-lg">MIMO Standalone</span>
              </Link>

              {/* Nav Links */}
              <div className="flex space-x-1">
                {navItems.map((item) => (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                      isActivePath(location.pathname, item.path)
                        ? 'bg-gray-900 text-white'
                        : 'text-gray-300 hover:bg-gray-700 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-4">
              <div className="hidden text-xs text-gray-500 lg:block">
                Reference App v1.0
              </div>
              <UserMenu />
            </div>
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto">
        {children}
      </main>
    </div>
  );
};

export default AppShell;
