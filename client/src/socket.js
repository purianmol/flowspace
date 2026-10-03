import { io } from 'socket.io-client';

let socket = null;

// Lazily create a single shared socket. Auth rides along on the httpOnly cookie
// (withCredentials), so there's no token to pass in JS.
//
// Dev: no env var → connect to the current origin; Vite proxies /socket.io to
// the API on localhost:4000. Production (Vercel → Render): derive the backend
// origin from VITE_API_URL so the WebSocket handshake reaches Render directly.
function serverOrigin() {
  const apiUrl = import.meta.env.VITE_API_URL;
  if (!apiUrl) return undefined;
  try {
    return new URL(apiUrl).origin;
  } catch {
    return undefined;
  }
}

export function getSocket() {
  if (!socket) {
    socket = io(serverOrigin(), { autoConnect: true, withCredentials: true });
  }
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
