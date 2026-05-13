import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
    socket = io(`${API_BASE}/testing`, {
      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5,
    });
  }
  return socket;
}

export function connectSocket(): Socket {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

export function disconnectSocket() {
  socket?.disconnect();
}

export function joinExecutionRoom(executionId: string) {
  getSocket().emit('joinExecution', { executionId });
}

export function joinSessionRoom(sessionId: string) {
  getSocket().emit('joinSession', { sessionId });
}
