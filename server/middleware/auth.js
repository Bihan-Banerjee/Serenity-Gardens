import jwt from 'jsonwebtoken';
import User from '../models/User.js';

const protect = (req, res, next) => {
  const header = req.headers.authorization;

  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }

  const token = header.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Not authorized, no token' });
  }

  try {
    // Pinned so a token is only ever accepted under the algorithm these are
    // signed with, rather than whatever its own header asks for.
    req.user = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
  } catch (error) {
    return res.status(401).json({ message: 'Not authorized, token failed' });
  }

  next();
};

const adminProtect = async (req, res, next) => {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ message: 'Not authorized as an admin' });
  }

  // The token carries isAdmin from the moment it was issued and lasts a week,
  // so a revoked admin would keep full access until it expired. Admin routes
  // are low traffic, so the current role is read back before each one.
  try {
    const current = await User.findById(req.user.id).select('isAdmin');

    if (!current || !current.isAdmin) {
      return res.status(403).json({ message: 'Not authorized as an admin' });
    }
  } catch (error) {
    return res.status(500).json({ message: 'Could not verify admin access' });
  }

  next();
};

export { protect, adminProtect };
