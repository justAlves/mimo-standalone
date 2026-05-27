import React from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../hooks/useSession';
import { logout } from '../../services/authClient';

const UserMenu: React.FC = () => {
  const { data, authenticated, isPending, refetch } = useSession();
  const [error, setError] = React.useState('');
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  async function handleLogout() {
    setIsSigningOut(true);
    setError('');

    try {
      await logout();
      await refetch();
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : 'Falha ao encerrar sessão');
    } finally {
      setIsSigningOut(false);
    }
  }

  if (isPending) {
    return <div className="text-xs text-gray-500">Sessão...</div>;
  }

  if (!authenticated || !data?.user) {
    return (
      <Link
        to="/login"
        className="rounded-full border border-gray-700 px-3 py-2 text-xs font-medium text-gray-200 transition hover:border-blue-500 hover:text-white"
      >
        Entrar
      </Link>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right md:block">
        <p className="text-sm font-medium text-white">{data.user.name}</p>
        <p className="text-xs text-gray-400">{data.user.email}</p>
      </div>
      <button
        type="button"
        onClick={handleLogout}
        disabled={isSigningOut}
        className="rounded-full border border-gray-700 px-3 py-2 text-xs font-medium text-gray-200 transition hover:border-red-500 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSigningOut ? 'Saindo...' : 'Logout'}
      </button>
      {error && <p className="hidden text-xs text-red-300 lg:block">{error}</p>}
    </div>
  );
};

export default UserMenu;
