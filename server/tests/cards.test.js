import { describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

class AuthedClient {
  constructor(token) { this.token = token; }
  auth(req) { return req.set('Authorization', `Bearer ${this.token}`); }
}

async function makeUser(name, email) {
  const res = await request(app).post('/api/auth/register').send({ name, email, password: 'pw123456' });
  return new AuthedClient(res.body.token);
}

let owner, outsider, board;

async function addList(title = 'To Do') {
  const res = await owner.auth(request(app).post(`/api/boards/${board._id}/lists`)).send({ title });
  return res.body.list;
}

async function addCard(listId, title = 'A card') {
  const res = await owner.auth(request(app).post(`/api/lists/${listId}/cards`)).send({ title });
  return res.body.card;
}

beforeEach(async () => {
  owner = await makeUser('Owner', 'owner@c.com');
  outsider = await makeUser('Outsider', 'out@c.com');
  const res = await owner.auth(request(app).post('/api/boards')).send({ title: 'Test board' });
  board = res.body.board;
});

describe('lists', () => {
  it('creates a list with ascending positions', async () => {
    const l1 = await addList('First');
    const l2 = await addList('Second');
    expect(l1.position).toBeLessThan(l2.position);
  });

  it('non-member cannot create a list (403)', async () => {
    const res = await outsider.auth(request(app).post(`/api/boards/${board._id}/lists`)).send({ title: 'X' });
    expect(res.status).toBe(403);
  });

  it('deletes a list and cascades its cards', async () => {
    const list = await addList();
    await addCard(list._id);
    await owner.auth(request(app).delete(`/api/lists/${list._id}`)).expect(204);
    const board2 = await owner.auth(request(app).get(`/api/boards/${board._id}`));
    expect(board2.body.cards).toHaveLength(0);
    expect(board2.body.lists).toHaveLength(0);
  });
});

describe('cards', () => {
  it('creates a card at the end of a list', async () => {
    const list = await addList();
    const c1 = await addCard(list._id, 'first');
    const c2 = await addCard(list._id, 'second');
    expect(c1.position).toBeLessThan(c2.position);
    expect(c1.list).toBe(list._id);
    expect(c1.version).toBe(0);
  });

  it('edits a card title and bumps version', async () => {
    const list = await addList();
    const card = await addCard(list._id, 'draft');
    const res = await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ title: 'final', description: 'details' });
    expect(res.status).toBe(200);
    expect(res.body.card.title).toBe('final');
    expect(res.body.card.description).toBe('details');
    expect(res.body.card.version).toBe(1);
  });

  it('moves a card to another list via midpoint positioning', async () => {
    const todo = await addList('To Do');
    const doing = await addList('Doing');
    const a = await addCard(doing._id, 'a');
    const b = await addCard(doing._id, 'b');
    const card = await addCard(todo._id, 'mover');

    const res = await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ list: doing._id, before: a.position, after: b.position });

    expect(res.status).toBe(200);
    expect(res.body.card.list).toBe(doing._id);
    expect(res.body.card.position).toBeGreaterThan(a.position);
    expect(res.body.card.position).toBeLessThan(b.position);
  });

  it('rejects moving a card to a list on another board (400)', async () => {
    const list = await addList();
    const card = await addCard(list._id);
    const otherBoard = (
      await outsider.auth(request(app).post('/api/boards')).send({ title: 'Other' })
    ).body.board;
    const otherList = (
      await outsider
        .auth(request(app).post(`/api/boards/${otherBoard._id}/lists`))
        .send({ title: 'L' })
    ).body.list;

    const res = await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ list: otherList._id });
    expect(res.status).toBe(400);
  });

  it('non-member cannot edit a card (403)', async () => {
    const list = await addList();
    const card = await addCard(list._id);
    const res = await outsider
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ title: 'hacked' });
    expect(res.status).toBe(403);
  });

  it('accepts an edit whose version matches the current card', async () => {
    const list = await addList();
    const card = await addCard(list._id, 'v0');
    const res = await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ title: 'v1', version: 0 });
    expect(res.status).toBe(200);
    expect(res.body.card.version).toBe(1);
  });

  it('rejects a stale-version edit with 409 and returns the current card', async () => {
    const list = await addList();
    const card = await addCard(list._id, 'v0');
    await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ title: 'v1', version: 0 })
      .expect(200);
    const res = await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ title: 'v2', version: 0 });
    expect(res.status).toBe(409);
    expect(res.body.card.title).toBe('v1');
    expect(res.body.card.version).toBe(1);
  });

  it('allows edits with no version (last-writer-wins moves)', async () => {
    const list = await addList();
    const card = await addCard(list._id, 'v0');
    const res = await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ title: 'moved' });
    expect(res.status).toBe(200);
  });

  it('deletes a card', async () => {
    const list = await addList();
    const card = await addCard(list._id);
    await owner.auth(request(app).delete(`/api/cards/${card._id}`)).expect(204);
    const board2 = await owner.auth(request(app).get(`/api/boards/${board._id}`));
    expect(board2.body.cards).toHaveLength(0);
  });

  it('deleting a board cascades lists and cards', async () => {
    const list = await addList();
    await addCard(list._id);
    await owner.auth(request(app).delete(`/api/boards/${board._id}`)).expect(204);
    await owner.auth(request(app).get(`/api/boards/${board._id}`)).expect(404);
  });
});

describe('activity history', () => {
  it('records a human-readable entry when a card is created', async () => {
    const list = await addList('To Do');
    await addCard(list._id, 'Wire up auth');
    const res = await owner.auth(request(app).get(`/api/boards/${board._id}/activity`));
    expect(res.status).toBe(200);
    const created = res.body.activities.find((a) => a.type === 'card.created');
    expect(created).toBeTruthy();
    expect(created.actorName).toBe('Owner');
    expect(created.text).toContain('Wire up auth');
  });

  it('records a move with the destination list', async () => {
    const todo = await addList('To Do');
    const done = await addList('Done');
    const card = await addCard(todo._id, 'Ship it');
    await owner
      .auth(request(app).patch(`/api/cards/${card._id}`))
      .send({ list: done._id });
    const res = await owner.auth(request(app).get(`/api/boards/${board._id}/activity`));
    const moved = res.body.activities.find((a) => a.type === 'card.moved');
    expect(moved.text).toContain('Done');
  });

  it('is newest-first and scoped to the board', async () => {
    const list = await addList('To Do');
    await addCard(list._id, 'first');
    await addCard(list._id, 'second');
    const res = await owner.auth(request(app).get(`/api/boards/${board._id}/activity`));
    expect(res.body.activities[0].text).toContain('second');
  });

  it('denies activity access to non-members (403)', async () => {
    const res = await outsider.auth(request(app).get(`/api/boards/${board._id}/activity`));
    expect(res.status).toBe(403);
  });

  it('paginates with a cursor and returns non-overlapping pages', async () => {
    const list = await addList('To Do');
    for (let i = 0; i < 5; i++) await addCard(list._id, `c${i}`);

    const first = await owner.auth(
      request(app).get(`/api/boards/${board._id}/activity?limit=3`)
    );
    expect(first.body.activities).toHaveLength(3);
    expect(first.body.nextCursor).toBeTruthy();

    const next = await owner.auth(
      request(app).get(
        `/api/boards/${board._id}/activity?limit=3&cursor=${first.body.nextCursor}`
      )
    );
    const firstIds = first.body.activities.map((a) => a._id);
    const nextIds = next.body.activities.map((a) => a._id);
    expect(nextIds.some((id) => firstIds.includes(id))).toBe(false);
  });
});

describe('real-time broadcasts', () => {
  it('broadcasts card:created exactly once per create request', async () => {
    const list = await addList();
    const emitted = [];
    app.set('io', {
      to: () => ({ emit: (event, payload) => emitted.push({ event, payload }) }),
    });

    try {
      const res = await owner
        .auth(request(app).post(`/api/lists/${list._id}/cards`))
        .send({ title: 'only once' });
      expect(res.status).toBe(201);

      const created = emitted.filter((e) => e.event === 'card:created');
      expect(created).toHaveLength(1);
      expect(String(created[0].payload.card._id)).toBe(res.body.card._id);

      const boardRes = await owner.auth(request(app).get(`/api/boards/${board._id}`));
      const matches = boardRes.body.cards.filter((c) => c._id === res.body.card._id);
      expect(matches).toHaveLength(1);
    } finally {
      app.set('io', null);
    }
  });

  it('broadcasts list:created exactly once per create request', async () => {
    const emitted = [];
    app.set('io', {
      to: () => ({ emit: (event, payload) => emitted.push({ event, payload }) }),
    });

    try {
      const res = await owner
        .auth(request(app).post(`/api/boards/${board._id}/lists`))
        .send({ title: 'Only once' });
      expect(res.status).toBe(201);
      expect(emitted.filter((e) => e.event === 'list:created')).toHaveLength(1);
    } finally {
      app.set('io', null);
    }
  });

  it('broadcasts board:deleted when the board is removed', async () => {
    const emitted = [];
    app.set('io', {
      to: () => ({ emit: (event, payload) => emitted.push({ event, payload }) }),
    });

    try {
      await owner.auth(request(app).delete(`/api/boards/${board._id}`)).expect(204);
      const deleted = emitted.find((e) => e.event === 'board:deleted');
      expect(deleted).toBeTruthy();
      expect(String(deleted.payload.boardId)).toBe(String(board._id));
    } finally {
      app.set('io', null);
    }
  });
});

describe('board hydration', () => {
  it('returns lists and cards ordered by position', async () => {
    const todo = await addList('To Do');
    const done = await addList('Done');
    await addCard(todo._id, 't1');
    await addCard(todo._id, 't2');
    await addCard(done._id, 'd1');

    const res = await owner.auth(request(app).get(`/api/boards/${board._id}`));
    expect(res.status).toBe(200);
    expect(res.body.lists).toHaveLength(2);
    expect(res.body.cards).toHaveLength(3);
    const positions = res.body.cards.map((c) => c.position);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
});
