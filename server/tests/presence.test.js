import { describe, it, expect } from '@jest/globals';
import { PresenceTracker } from '../src/sockets/presence.js';

describe('PresenceTracker', () => {
  it('counts a single user once even with multiple sockets', () => {
    const p = new PresenceTracker();
    p.join('b1', 'u1');
    p.join('b1', 'u1');
    expect(p.usersIn('b1')).toEqual(['u1']);
    p.leave('b1', 'u1');
    expect(p.usersIn('b1')).toEqual(['u1']);
    p.leave('b1', 'u1');
    expect(p.usersIn('b1')).toEqual([]);
  });

  it('tracks multiple distinct users per board', () => {
    const p = new PresenceTracker();
    p.join('b1', 'u1');
    p.join('b1', 'u2');
    p.join('b2', 'u1');
    expect(new Set(p.usersIn('b1'))).toEqual(new Set(['u1', 'u2']));
    expect(p.usersIn('b2')).toEqual(['u1']);
  });

  it('leave reports a change only when the user has no sockets left', () => {
    const p = new PresenceTracker();
    p.join('b1', 'u1');
    p.join('b1', 'u1');
    expect(p.leave('b1', 'u1')).toBe(false);
    expect(p.leave('b1', 'u1')).toBe(true);
  });

  it('disconnect clears all boards held by that socket and reports changes', () => {
    const p = new PresenceTracker();
    p.join('b1', 'u1');
    p.join('b2', 'u1');
    const changed = p.disconnect(new Set(['b1', 'b2']), 'u1');
    expect(changed.sort()).toEqual(['b1', 'b2']);
    expect(p.usersIn('b1')).toEqual([]);
    expect(p.usersIn('b2')).toEqual([]);
  });

  it('does not remove other users on disconnect', () => {
    const p = new PresenceTracker();
    p.join('b1', 'u1');
    p.join('b1', 'u2');
    p.disconnect(new Set(['b1']), 'u1');
    expect(p.usersIn('b1')).toEqual(['u2']);
  });
});
