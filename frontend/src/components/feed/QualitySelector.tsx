/**
 * QualitySelector Component
 *
 * Provides a dropdown to select video quality/bitrate for WebRTC streams.
 * Shows current connection statistics and allows manual quality adjustment.
 */

import React, { memo } from 'react';
import { CheckIcon, ChevronDownIcon, SignalIcon } from '@heroicons/react/24/outline';
import type { WHEPStats } from '../../utils/WHEPClient';

export type QualityPreset = 'auto' | 'high' | 'medium' | 'low';

export interface QualitySelectorProps {
  currentQuality: QualityPreset;
  stats?: WHEPStats | null;
  onQualityChange: (quality: QualityPreset) => void;
  disabled?: boolean;
  className?: string;
}

interface QualityOption {
  value: QualityPreset;
  label: string;
  description: string;
}

const QUALITY_OPTIONS: QualityOption[] = [
  {
    value: 'auto',
    label: 'Auto',
    description: 'Automatic quality based on connection',
  },
  {
    value: 'high',
    label: 'High',
    description: 'Original quality (highest bitrate)',
  },
  {
    value: 'medium',
    label: 'Medium',
    description: 'Balanced quality and bandwidth',
  },
  {
    value: 'low',
    label: 'Low',
    description: 'Minimum bandwidth (lower quality)',
  },
];

/**
 * Format bitrate for display (e.g., 2.5 Mbps)
 */
function formatBitrate(bitsPerSecond: number): string {
  if (bitsPerSecond === 0) return 'N/A';

  const mbps = bitsPerSecond / 1_000_000;
  if (mbps >= 1) {
    return `${mbps.toFixed(1)} Mbps`;
  }

  const kbps = bitsPerSecond / 1_000;
  return `${kbps.toFixed(0)} Kbps`;
}

/**
 * Format latency for display (e.g., 45 ms)
 */
function formatLatency(milliseconds: number): string {
  if (milliseconds === 0) return 'N/A';
  return `${Math.round(milliseconds)} ms`;
}

/**
 * Format resolution for display (e.g., 1920x1080)
 */
function formatResolution(resolution: { width: number; height: number }): string {
  if (resolution.width === 0 || resolution.height === 0) return 'N/A';
  return `${resolution.width}×${resolution.height}`;
}

/**
 * Get connection quality indicator color
 */
function getQualityColor(packetLoss: number, roundTripTime: number): string {
  if (packetLoss > 5 || roundTripTime > 200) {
    return 'text-red-500';
  } else if (packetLoss > 2 || roundTripTime > 100) {
    return 'text-yellow-500';
  }
  return 'text-green-500';
}

const QualitySelector = memo<QualitySelectorProps>(({
  currentQuality,
  stats,
  onQualityChange,
  disabled = false,
  className = '',
}) => {
  const [isOpen, setIsOpen] = React.useState(false);

  const qualityColor = stats
    ? getQualityColor(stats.packetLoss, stats.roundTripTime)
    : 'text-gray-400';

  return (
    <div className={`relative ${className}`}>
      {/* Quality Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        disabled={disabled}
        className={`
          flex items-center space-x-2 px-3 py-2 rounded-lg transition-colors
          ${disabled
            ? 'bg-gray-100 dark:bg-gray-700 text-gray-400 cursor-not-allowed'
            : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-white hover:bg-gray-200 dark:hover:bg-gray-600'
          }
        `}
        title="Video Quality Settings"
      >
        <SignalIcon className={`h-4 w-4 ${qualityColor}`} />
        <span className="text-sm font-medium">{QUALITY_OPTIONS.find(q => q.value === currentQuality)?.label}</span>
        <ChevronDownIcon className={`h-3 w-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />

          {/* Menu - Opens upward */}
          <div className="absolute right-0 bottom-full mb-2 w-72 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 z-50 overflow-hidden">
            {/* Stats Display */}
            {stats && (
              <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">
                <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Connection Stats</div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <div className="text-gray-500 dark:text-gray-400">Bitrate</div>
                    <div className="font-medium text-gray-900 dark:text-white">
                      {formatBitrate(stats.bitrate)}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500 dark:text-gray-400">Latency</div>
                    <div className="font-medium text-gray-900 dark:text-white">
                      {formatLatency(stats.roundTripTime)}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500 dark:text-gray-400">Resolution</div>
                    <div className="font-medium text-gray-900 dark:text-white">
                      {formatResolution(stats.resolution)}
                    </div>
                  </div>
                  <div>
                    <div className="text-gray-500 dark:text-gray-400">FPS</div>
                    <div className="font-medium text-gray-900 dark:text-white">
                      {stats.framesPerSecond ? Math.round(stats.framesPerSecond) : 'N/A'}
                    </div>
                  </div>
                  <div className="col-span-2">
                    <div className="text-gray-500 dark:text-gray-400">Packet Loss</div>
                    <div className={`font-medium ${stats.packetLoss > 2 ? 'text-red-500' : 'text-green-500'}`}>
                      {stats.packetLoss.toFixed(2)}%
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Quality Options */}
            <div className="py-1">
              {QUALITY_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  onClick={() => {
                    onQualityChange(option.value);
                    setIsOpen(false);
                  }}
                  className={`
                    w-full px-4 py-2 text-left transition-colors flex items-center justify-between
                    ${currentQuality === option.value
                      ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }
                  `}
                >
                  <div>
                    <div className="text-sm font-medium">{option.label}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">{option.description}</div>
                  </div>
                  {currentQuality === option.value && (
                    <CheckIcon className="h-4 w-4" />
                  )}
                </button>
              ))}
            </div>

            {/* Footer Note */}
            <div className="px-4 py-2 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">
              <p className="text-xs text-gray-500 dark:text-gray-400">
                Quality adjustments may take a few seconds to apply
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
});

QualitySelector.displayName = 'QualitySelector';

export default QualitySelector;
