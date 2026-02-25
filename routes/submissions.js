const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const Submission = require('../models/Submission');
const { authMiddleware } = require('../middleware/auth');
const { simpleServerVerify } = require('../server_utils');

const UPLOAD_DIR = process.env.UPLOAD_DIR || './uploads';

// Multer configuration with file validation
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userDir = path.join(UPLOAD_DIR, req.userId || 'anonymous');
    if (!fs.existsSync(userDir)) {
      fs.mkdirSync(userDir, { recursive: true });
    }
    cb(null, userDir);
  },
  filename: (req, file, cb) => {
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, unique + path.extname(file.originalname));
  }
});

const fileFilter = (req, file, cb) => {
  const allowedTypes = ['video/webm', 'video/mp4', 'video/quicktime'];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only video files are allowed.'), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 100 * 1024 * 1024 // 100MB max
  }
});

// @route   POST /api/submissions/upload
// @desc    Upload video submission
// @access  Private
router.post('/upload', authMiddleware, upload.single('video'), async (req, res) => {
  try {
    const { test, analysis } = req.body;
    
    // Validation
    if (!test) {
      return res.status(400).json({ error: 'Test type is required' });
    }

    const analysisObj = analysis ? JSON.parse(analysis) : null;
    const videoPath = req.file ? req.file.path : null;
    const videoSize = req.file ? req.file.size : 0;
    const cheatFlag = analysisObj?.cheat?.suspicious || false;

    // Create submission
    const submission = new Submission({
      user: req.userId,
      email: req.user.email,
      test,
      analysis: analysisObj,
      metrics: analysisObj?.metrics || {},
      cheatFlag,
      videoPath,
      videoSize,
      deviceInfo: {
        userAgent: req.headers['user-agent'],
        platform: req.body.platform
      }
    });

    // Server-side verification
    const verification = simpleServerVerify(analysisObj || {});
    submission.serverVerification = verification;
    submission.cheatFlag = verification.suspicious || cheatFlag;

    // Calculate score
    submission.calculateScore();

    await submission.save();

    // Send success response with upload progress info
    res.json({
      success: true,
      message: 'Submission uploaded successfully',
      id: submission._id,
      score: submission.score,
      serverVerification: verification
    });

  } catch (error) {
    console.error('Upload error:', error);
    // Clean up uploaded file if there was an error
    if (req.file && req.file.path) {
      fs.unlink(req.file.path, (err) => {
        if (err) console.error('Failed to delete file:', err);
      });
    }
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/submissions
// @desc    Get user's submissions
// @access  Private
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { test, status, limit = 50, page = 1 } = req.query;

    const query = { user: req.userId };
    if (test) query.test = test;
    if (status) query.status = status;

    const skip = (page - 1) * limit;

    const submissions = await Submission.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .lean();

    const total = await Submission.countDocuments(query);

    res.json({
      success: true,
      count: submissions.length,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / limit),
      results: submissions
    });
  } catch (error) {
    console.error('Get submissions error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/submissions/:id
// @desc    Get single submission
// @access  Private
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.id)
      .populate('user', 'name email')
      .populate('reviewedBy', 'name email');

    if (!submission) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    // Check ownership or admin
    if (submission.user._id.toString() !== req.userId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({ success: true, submission });
  } catch (error) {
    console.error('Get submission error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   DELETE /api/submissions/:id
// @desc    Delete submission
// @access  Private
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.id);

    if (!submission) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    // Check ownership or admin
    if (submission.user.toString() !== req.userId && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Delete video file
    if (submission.videoPath && fs.existsSync(submission.videoPath)) {
      fs.unlinkSync(submission.videoPath);
    }

    await submission.deleteOne();

    res.json({
      success: true,
      message: 'Submission deleted successfully'
    });
  } catch (error) {
    console.error('Delete submission error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/submissions/stats/overview
// @desc    Get user statistics
// @access  Private
router.get('/stats/overview', authMiddleware, async (req, res) => {
  try {
    const userId = req.userId;

    const totalSubmissions = await Submission.countDocuments({ user: userId });
    
    const bestScores = await Submission.aggregate([
      { $match: { user: mongoose.Types.ObjectId(userId) } },
      { $group: {
          _id: '$test',
          bestScore: { $max: '$score' },
          count: { $sum: 1 }
        }
      }
    ]);

    const recentSubmissions = await Submission.find({ user: userId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('test score createdAt status')
      .lean();

    res.json({
      success: true,
      stats: {
        totalSubmissions,
        bestScores,
        recentSubmissions
      }
    });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;