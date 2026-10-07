import { User } from '../models/User.js';

// GET /api/users/search?q=... — find users by name or email so the board owner
// can invite collaborators without typing a full email address. Requires auth;
// returns minimal profile data and no sensitive fields.
export async function searchUsers(req, res, next) {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ users: [] });

    const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(escaped, 'i');
    const users = await User.find({
      $or: [{ name: rx }, { email: rx }],
    })
      .select('name email')
      .limit(10)
      .lean();

    res.json({ users });
  } catch (err) {
    next(err);
  }
}
