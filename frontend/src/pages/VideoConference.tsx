import React, { useState, useCallback } from 'react';
import JoinForm from '../components/conference/JoinForm';
import ConferenceRoom from '../components/conference/ConferenceRoom';

const VideoConference: React.FC = () => {
  const [isJoined, setIsJoined] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [roomId, setRoomId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleJoin = useCallback(async (name: string, room: string) => {
    setIsLoading(true);
    setError(null);

    try {
      setDisplayName(name);
      setRoomId(room);
      setIsJoined(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to join conference');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const handleLeave = useCallback(() => {
    setIsJoined(false);
    setDisplayName('');
    setRoomId('');
    setError(null);
  }, []);

  if (isJoined && displayName && roomId) {
    return <ConferenceRoom displayName={displayName} roomId={roomId} onLeave={handleLeave} />;
  }

  return (
    <div className="p-6">
      <JoinForm onJoin={handleJoin} isLoading={isLoading} error={error} />
    </div>
  );
};

export default VideoConference;
