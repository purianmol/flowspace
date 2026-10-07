import { describe, it, expect, beforeEach } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

// Helper: an authenticated supertest agent pre-seeded with a JWT header.
class AuthedClient {
  constructor(token, userId) {
    this.token = token;
    this.userId = userId;
  }
  auth(req) {
    return req.set('Authorization', `Bearer ${this.token}`);
  }
}

async function makeUser(name = 'User', email = `${name.toLowerCase()}@test.com`) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name, email, password: 'password123' });
  return new AuthedClient(res.body.token, res.body.user._id);
}

let owner;
let member;
let outsider;

beforeEach(async () => {
  owner = await makeUser('Owner', 'owner@test.com');
  member = await makeUser('Member', 'member@test.com');
  outsider = await makeUser('Outsider', 'outsider@test.com');
});

describe('boards CRUD', () => {
  it('creates a board and lists it', async () => {
    await owner.auth(request(app).post('/api/boards')).send({ title: 'My Board' }).expect(201);
    const list = await owner.auth(request(app).get('/api/boards'));
    expect(list.body.boards).toHaveLength(1);
    expect(list.body.boards[0].title).toBe('My Board');
  });

  it('only shows boards the caller belongs to', async () => {
    await owner.auth(request(app).post('/api/boards')).send({ title: 'Owners board' });
    const res = await outsider.auth(request(app).get('/api/boards'));
    expect(res.body.boards).toHaveLength(0);
  });

  it('owner can rename a board', async () => {
    const created = await owner.auth(request(app).post('/api/boards')).send({ title: 'Old' });
    const id = created.body.board._id;
    const res = await owner.auth(request(app).patch(`/api/boards/${id}`)).send({ title: 'New' });
    expect(res.status).toBe(200);
    expect(res.body.board.title).toBe('New');
  });

  it('non-member cannot access a board (403)', async () => {
    const created = await owner.auth(request(app).post('/api/boards')).send({ title: 'Private' });
    const id = created.body.board._id;
    const res = await outsider.auth(request(app).get(`/api/boards/${id}`));
    expect(res.status).toBe(403);
  });

  it('owner can delete a board', async () => {
    const created = await owner.auth(request(app).post('/api/boards')).send({ title: 'Tmp' });
    const id = created.body.board._id;
    await owner.auth(request(app).delete(`/api/boards/${id}`)).expect(204);
    await owner.auth(request(app).get(`/api/boards/${id}`)).expect(404);
  });
});

describe('membership', () => {
  let boardId;
  beforeEach(async () => {
    const res = await owner
      .auth(request(app).post('/api/boards'))
      .send({ title: 'Shared board' });
    boardId = res.body.board._id;
  });

  it('owner can add a member by email', async () => {
    const res = await owner
      .auth(request(app).post(`/api/boards/${boardId}/members`))
      .send({ email: 'member@test.com' });
    expect(res.status).toBe(201);
    expect(res.body.board.members).toHaveLength(2);
  });

  it('added member can read the board', async () => {
    await owner
      .auth(request(app).post(`/api/boards/${boardId}/members`))
      .send({ email: 'member@test.com' });
    const res = await member.auth(request(app).get(`/api/boards/${boardId}`));
    expect(res.status).toBe(200);
  });

  it('member cannot rename the board (owner-only, 403)', async () => {
    await owner
      .auth(request(app).post(`/api/boards/${boardId}/members`))
      .send({ email: 'member@test.com' });
    const res = await member
      .auth(request(app).patch(`/api/boards/${boardId}`))
      .send({ title: 'Hacked' });
    expect(res.status).toBe(403);
  });

  it('owner can promote a member to co-owner', async () => {
    await owner
      .auth(request(app).post(`/api/boards/${boardId}/members`))
      .send({ email: 'member@test.com' });
    const res = await owner
      .auth(request(app).patch(`/api/boards/${boardId}/members/${member.userId}`))
      .send({ role: 'owner' });
    expect(res.status).toBe(200);
    const promoted = res.body.board.members.find(
      (m) => String(m.user._id) === String(member.userId)
    );
    expect(promoted.role).toBe('owner');
  });

  it('co-owner can rename the board', async () => {
    await owner
      .auth(request(app).post(`/api/boards/${boardId}/members`))
      .send({ email: 'member@test.com', role: 'owner' });
    const res = await member
      .auth(request(app).patch(`/api/boards/${boardId}`))
      .send({ title: 'Both own it now' });
    expect(res.status).toBe(200);
  });

  it('cannot change the role of the board owner', async () => {
    const res = await owner
      .auth(request(app).patch(`/api/boards/${boardId}/members/${owner.userId}`))
      .send({ role: 'member' });
    expect(res.status).toBe(400);
  });

  it('owner can remove a member and the board hides from them', async () => {
    await owner
      .auth(request(app).post(`/api/boards/${boardId}/members`))
      .send({ email: 'member@test.com' });
    await owner
      .auth(request(app).delete(`/api/boards/${boardId}/members/${member.userId}`))
      .expect(200);
    const res = await member.auth(request(app).get(`/api/boards/${boardId}`));
    expect(res.status).toBe(403);
  });

  it('cannot remove the board owner', async () => {
    const res = await owner
      .auth(request(app).delete(`/api/boards/${boardId}/members/${owner.userId}`));
    expect(res.status).toBe(400);
  });
});

describe('member search', () => {
  it('finds users by partial name/email and hides them from the boards list', async () => {
    const res = await owner
      .auth(request(app).get('/api/users/search'))
      .query({ q: 'mem' });
    expect(res.status).toBe(200);
    expect(res.body.users.length).toBeGreaterThan(0);
    const found = res.body.users.find((u) => u.email === 'member@test.com');
    expect(found).toBeTruthy();
    expect(found.passwordHash).toBeUndefined();
  });

  it('returns an empty list for a search without results', async () => {
    const res = await owner
      .auth(request(app).get('/api/users/search'))
      .query({ q: 'zzz-no-such-user' });
    expect(res.body.users).toEqual([]);
  });
});
