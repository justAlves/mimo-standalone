import React from 'react';

interface ConnectionStatusProps {
  streamName: string;
  isActive: boolean;
  className?: string;
}

const ConnectionStatus: React.FC<ConnectionStatusProps> = ({ streamName, isActive, className = '' }) => {
  return (
    <div className={`absolute top-2 left-2 z-10 ${className}`}>
      <div className="flex items-center space-x-2 px-2 py-1 bg-black/70 rounded-full text-xs text-white">
        <div className={`w-2 h-2 rounded-full ${isActive ? 'bg-green-500' : 'bg-red-500'} ${isActive ? 'animate-pulse' : ''}`} />
        <span className="truncate max-w-[120px]">{streamName}</span>
      </div>
    </div>
  );
};

export default ConnectionStatus;
