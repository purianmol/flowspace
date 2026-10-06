// Tracks which users are currently viewing which board ("live presence") so the
// client can show who's online. Rooms are per board; users are keyed by id and
// multiple tabs/sockets of the same user count once. Pure logic with no
// Socket.io dependency so it can be unit-tested in isolation.
export class PresenceTracker {
  constructor() {
    // boardId -> Map<userId, number of connected sockets>
    this._boards = new Map();
  }

  // A socket joined a board room.
  join(boardId, userId) {
    const id = String(boardId);
    const uid = String(userId);
    let users = this._boards.get(id);
    if (!users) {
      users = new Map();
      this._boards.set(id, users);
    }
    users.set(uid, (users.get(uid) || 0) + 1);
  }

  // One socket left a board room. Returns true if the board's presence changed
  // (i.e. this user now has zero sockets in it).
  leave(boardId, userId) {
    const id = String(boardId);
    const users = this._boards.get(id);
    if (!users) return false;
    const uid = String(userId);
    const remaining = (users.get(uid) || 1) - 1;
    const removed = remaining <= 0;
    if (removed) users.delete(uid);
    else users.set(uid, remaining);
    if (users.size === 0) this._boards.delete(id);
    return removed;
  }

  // Remove all memberships held by a socket that just disconnected.
  // Returns the board ids whose presence changed, so callers can re-broadcast.
  disconnect(socketBoardIds, userId) {
    const changed = [];
    for (const boardId of socketBoardIds) {
      if (this.leave(boardId, userId)) changed.push(String(boardId));
    }
    return changed;
  }

  usersIn(boardId) {
    const users = this._boards.get(String(boardId));
    return users ? [...users.keys()] : [];
  }
}
