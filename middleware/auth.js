const jwt = require('jsonwebtoken');
const User = require('../models/User');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-jwt-key-change-this';

// Verify JWT token and attach userId to request
const authMiddleware = async (req, res, next) => {
  try {
    // Get token from header
    const token = req.header('Authorization')?.replace('Bearer ', '');
    
    if (!token) {
      return res.status(401).json({ error: 'No token, authorization denied' });
    }

    // Verify token
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;

    // Check if user still exists
    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'Account is disabled' });
    }

    req.user = user;
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(401).json({ error: 'Token is not valid' });
  }
};

// Check if user is admin
const adminMiddleware = async (req, res, next) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied. Admin only.' });
    }
    next();
  } catch (error) {
    console.error('Admin middleware error:', error);
    res.status(500).json({ error: error.message });
  }
};

// Check if user is admin or coach
const staffMiddleware = async (req, res, next) => {
  try {
    if (!req.user || !['admin', 'coach'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied. Staff only.' });
    }
    next();
  } catch (error) {
    console.error('Staff middleware error:', error);
    res.status(500).json({ error: error.message });
  }
};

module.exports = {
  authMiddleware,
  adminMiddleware,
  staffMiddleware
};