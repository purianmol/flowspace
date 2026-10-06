import { verifyToken, TOKEN_COOKIE } from '../utils/token.js';
import { Board } from '../models/Board.js';
import { PresenceTracker } from './presence.js';

export const boardRoom = (boardId) => `board:${boardId}`;

// Pull the JWT out of the cookie header (web client) or the handshake auth
// payload (programmatic clients).
function tokenFromHandshake(socket) {
  const fromAuth = socket.handshake.auth?.token;
  if (fromAuth) return fromAuth;

  const cookieHeader = socket.handshake.headers?.cookie || '';
  const match = cookieHeader
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${TOKEN_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(TOKEN_COOKIE.length + 1)) : null;
}

// Wire up Socket.io: authenticate every connection with the same JWT as the
// REST API, then let clients join/leave a board's room (membership-checked).
// Presence is tracked per board so every connected member can see who's online.
export function registerSockets(io, presence = new PresenceTracker()) {
  // Handshake auth — reject sockets without a valid token.
  io.use((socket, next) => {
    const token = tokenFromHandshake(socket);
    if (!token) return next(new Error('Authentication required'));
    try {
      const { userId } = verifyToken(token);
      socket.userId = userId;
      socket.joinedBoards = new Set();
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    // Join a board room only if the user is actually a member of it.
    socket.on('board:join', async (boardId, ack) => {
      try {
        const board = await Board.findById(boardId);
        if (!board || !board.membershipOf(socket.userId)) {
          if (ack) ack({ ok: false, error: 'Not a member of this board' });
          return;
        }
        socket.join(boardRoom(boardId));
        socket.joinedBoards.add(String(boardId));
        const online = presence.usersIn(boardId);
        presence.join(boardId, socket.userId);
        io.to(boardRoom(boardId)).emit('presence:update', {
          boardId: String(boardId),
          online: presence.usersIn(boardId),
        });
        if (ack) ack({ ok: true, online });
      } catch {
        if (ack) ack({ ok: false, error: 'Could not join board' });
      }
    });

    socket.on('board:leave', (boardId) => {
      socket.leave(boardRoom(boardId));
      socket.joinedBoards.delete(String(boardId));
      if (presence.leave(boardId, socket.userId)) {
        io.to(boardRoom(boardId)).emit('presence:update', {
          boardId: String(boardId),
          online: presence.usersIn(boardId),
        });
      }
    });

    // Clean up presence when a socket drops (refresh, offline, tab close).
    socket.on('disconnect', () => {
      for (const boardId of presence.disconnect(socket.joinedBoards, socket.userId)) {
        io.to(boardRoom(boardId)).emit('presence:update', {
          boardId,
          online: presence.usersIn(boardId),
        });
      }
      socket.joinedBoards.clear();
    });
  });
}
