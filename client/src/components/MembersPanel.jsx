import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client.js';
import Avatar from './Avatar.jsx';

// "Members" slide-over: the owner can invite people (search by name/email),
// promote/demote co-owners, and remove members. Everyone sees who's online.
export default function MembersPanel({
  open,
  boardId,
  members,          // [{ user: { _id, name, email }, role }]
  currentUserId,
  isOwner,
  online,           // [userId, ...]
  onMembersChange,  // called with the updated members array
  onClose,
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const searchTimer = useRef(null);

  useEffect(() => {
    if (!open) {
      setQ('');
      setResults([]);
      setError('');
    }
  }, [open]);

  useEffect(() => {
    clearTimeout(searchTimer.current);
    if (!open || !q.trim() || q.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    searchTimer.current = setTimeout(async () => {
      try {
        const { data } = await api.get('/users/search', { params: { q: q.trim() } });
        // Don't suggest people who are already members.
        const known = members.map((m) => String(m.user._id));
        setResults(data.users.filter((u) => !known.includes(u._id)));
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(searchTimer.current);
  }, [open, q, members]);

  async function invite(user) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/api/boards/${boardId}/members`, {
        email: user.email,
      });
      onMembersChange(data.board.members);
      setQ('');
      setResults([]);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function setRole(userId, role) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.patch(`/api/boards/${boardId}/members/${userId}`, {
        role,
      });
      onMembersChange(data.board.members);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(userId) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await api.delete(`/api/boards/${boardId}/members/${userId}`);
      onMembersChange(data.board.members);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-30 flex justify-end bg-ink/30 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-sm flex-col border-l border-line bg-paper shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="font-display text-lg font-semibold text-ink">Members</h2>
          <button
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-muted transition hover:bg-ink/5 hover:text-ink"
            aria-label="Close"
          >
            ✕
          </button>
        </div>

        {isOwner && (
          <div className="border-b border-line p-4">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Invite by name or email…"
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
            />
            {searching && <p className="mt-2 text-xs text-muted">Searching…</p>}
            {results.length > 0 && (
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                {results.map((u) => (
                  <li
                    key={u._id}
                    className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2"
                  >
                    <Avatar name={u.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">{u.name}</p>
                      <p className="truncate text-xs text-muted">{u.email}</p>
                    </div>
                    <button
                      onClick={() => invite(u)}
                      disabled={busy}
                      className="rounded-md bg-accent px-2.5 py-1 text-xs font-semibold text-white hover:bg-accent-ink disabled:opacity-60"
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {q.trim().length >= 2 && !searching && results.length === 0 && (
              <p className="mt-2 text-xs text-muted">No one new found.</p>
            )}
          </div>
        )}

        {error && <p className="border-b border-line bg-accent/10 px-5 py-2 text-sm text-accent-ink">{error}</p>}

        <ul className="flex-1 space-y-1 overflow-y-auto p-4">
          {members.map((m) => {
            const uid = String(m.user._id);
            const isSelf = uid === String(currentUserId);
            const canManage = isOwner && !isSelf;
            return (
              <li key={uid} className="flex items-center gap-3 rounded-lg px-2 py-2">
                <Avatar name={m.user.name} size="md" online={online.includes(uid)} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">
                    {m.user.name}
                    {isSelf && <span className="ml-1 text-xs font-normal text-muted">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted">{m.user.email}</p>
                </div>
                {canManage ? (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setRole(uid, m.role === 'owner' ? 'member' : 'owner')}
                      disabled={busy}
                      title={m.role === 'owner' ? 'Demote to member' : 'Promote to owner'}
                      className="rounded-md border border-line px-2 py-1 text-xs font-medium text-ink hover:border-ink/30 disabled:opacity-60"
                    >
                      {m.role === 'owner' ? 'owner' : 'member'}
                    </button>
                    <button
                      onClick={() => remove(uid)}
                      disabled={busy}
                      title="Remove from board"
                      className="rounded-md px-2 py-1 text-xs font-medium text-muted transition hover:bg-accent/10 hover:text-accent-ink disabled:opacity-60"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-muted">{m.role}</span>
                )}
              </li>
            );
          })}
        </ul>

        <p className="border-t border-line p-4 text-xs text-muted">
          {online.length > 0 ? `${online.length} online now` : 'No one else is viewing this board right now.'}
        </p>
      </div>
    </div>
  );
}
