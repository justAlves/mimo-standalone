import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useSession } from '../../hooks/useSession';

const AuthGate: React.FC = () => {
  const location = useLocation();
  const { authenticated, isPending } = useSession();

  if (isPending) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center px-6">
        <div className="rounded-2xl border border-gray-800 bg-gray-900 px-6 py-5 text-sm text-gray-300">
          Validando sessão...
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
};

export default AuthGate;
