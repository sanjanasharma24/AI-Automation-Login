import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function getStatusColor(status: string): string {
  const map: Record<string, string> = {
    passed: 'text-green-400',
    failed: 'text-red-400',
    pending: 'text-yellow-400',
    running: 'text-blue-400',
    completed: 'text-green-400',
    cancelled: 'text-gray-400',
    recording: 'text-purple-400',
    ready: 'text-cyan-400',
    draft: 'text-gray-400',
  };
  return map[status] || 'text-gray-400';
}

export function getStatusBadgeClass(status: string): string {
  const map: Record<string, string> = {
    passed: 'bg-green-900/50 text-green-300 border-green-700',
    failed: 'bg-red-900/50 text-red-300 border-red-700',
    pending: 'bg-yellow-900/50 text-yellow-300 border-yellow-700',
    running: 'bg-blue-900/50 text-blue-300 border-blue-700',
    completed: 'bg-green-900/50 text-green-300 border-green-700',
    cancelled: 'bg-gray-900/50 text-gray-300 border-gray-700',
    recording: 'bg-purple-900/50 text-purple-300 border-purple-700',
    ready: 'bg-cyan-900/50 text-cyan-300 border-cyan-700',
    draft: 'bg-gray-900/50 text-gray-400 border-gray-700',
  };
  return map[status] || 'bg-gray-900/50 text-gray-400 border-gray-700';
}
