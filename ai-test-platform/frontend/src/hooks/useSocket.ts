'use client';
import { useEffect, useRef, useCallback } from 'react';
import { connectSocket, getSocket, joinExecutionRoom, joinSessionRoom } from '@/lib/socket';

export function useExecutionSocket(executionId: string | null, callbacks: {
  onProgress?: (data: any) => void;
  onTestResult?: (result: any) => void;
  onComplete?: (summary: any) => void;
}) {
  const socketRef = useRef(connectSocket());

  useEffect(() => {
    if (!executionId) return;
    const socket = socketRef.current;
    joinExecutionRoom(executionId);

    if (callbacks.onProgress) socket.on('executionProgress', callbacks.onProgress);
    if (callbacks.onTestResult) socket.on('testResult', callbacks.onTestResult);
    if (callbacks.onComplete) socket.on('executionComplete', callbacks.onComplete);

    return () => {
      socket.off('executionProgress');
      socket.off('testResult');
      socket.off('executionComplete');
    };
  }, [executionId]);
}

export function useAiSocket(sessionId: string | null, callbacks: {
  onProgress?: (data: any) => void;
}) {
  const socketRef = useRef(connectSocket());

  useEffect(() => {
    if (!sessionId) return;
    const socket = socketRef.current;
    joinSessionRoom(sessionId);

    if (callbacks.onProgress) socket.on('aiProgress', callbacks.onProgress);

    return () => {
      socket.off('aiProgress');
    };
  }, [sessionId]);
}
