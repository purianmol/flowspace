import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { searchUsers } from '../controllers/userController.js';

const router = Router();
router.use(requireAuth);

// Find users to invite to a board (partial name/email search).
router.get('/search', searchUsers);

export default router;
