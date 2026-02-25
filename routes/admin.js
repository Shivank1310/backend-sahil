const express = require('express');
const router = express.Router();
const Submission = require('../models/Submission');
const User = require('../models/User');
const { authMiddleware, adminMiddleware } = require('../middleware/auth');
const nodemailer = require('nodemailer');

// All admin routes require authentication and admin role
router.use(authMiddleware, adminMiddleware);

// @route   GET /api/admin/dashboard
// @desc    Get admin dashboard statistics
// @access  Admin
router.get('/dashboard', async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();
    const totalSubmissions = await Submission.countDocuments();
    const pendingReviews = await Submission.countDocuments({ status: 'pending' });
    const flaggedSubmissions = await Submission.countDocuments({ cheatFlag: true });

    // Recent submissions
    const recentSubmissions = await Submission.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .populate('user', 'name email')
      .lean();

    // Submissions by test type
    const submissionsByTest = await Submission.aggregate([
      { $group: { _id: '$test', count: { $sum: 1 }, avgScore: { $avg: '$score' } } }
    ]);

    // Daily submissions (last 7 days)
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    
    const dailySubmissions = await Submission.aggregate([
      { $match: { createdAt: { $gte: sevenDaysAgo } } },
      { $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          count: { $sum: 1 }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalSubmissions,
        pendingReviews,
        flaggedSubmissions,
        submissionsByTest,
        dailySubmissions,
        recentSubmissions
      }
    });
  } catch (error) {
    console.error('Admin dashboard error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/admin/submissions
// @desc    Get all submissions with filters
// @access  Admin
router.get('/submissions', async (req, res) => {
  try {
    const { 
      status, 
      test, 
      cheatFlag, 
      search, 
      limit = 50, 
      page = 1,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    const query = {};
    if (status) query.status = status;
    if (test) query.test = test;
    if (cheatFlag !== undefined) query.cheatFlag = cheatFlag === 'true';

    // Search by email
    if (search) {
      query.email = { $regex: search, $options: 'i' };
    }

    const skip = (page - 1) * limit;
    const sort = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };

    const submissions = await Submission.find(query)
      .sort(sort)
      .limit(parseInt(limit))
      .skip(skip)
      .populate('user', 'name email organization')
      .populate('reviewedBy', 'name email')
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
    console.error('Admin get submissions error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   PUT /api/admin/submissions/:id
// @desc    Update submission (approve/reject)
// @access  Admin
router.put('/submissions/:id', async (req, res) => {
  try {
    const { status, notes, score } = req.body;

    const submission = await Submission.findById(req.params.id);
    if (!submission) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    if (status) submission.status = status;
    if (notes) submission.notes = notes;
    if (score !== undefined) submission.score = score;
    
    submission.reviewedBy = req.userId;
    submission.reviewedAt = Date.now();

    await submission.save();

    // Send email notification to user
    if (process.env.EMAIL_ENABLED === 'true') {
      try {
        await sendResultEmail(submission);
      } catch (emailError) {
        console.error('Email send error:', emailError);
      }
    }

    res.json({
      success: true,
      message: 'Submission updated successfully',
      submission
    });
  } catch (error) {
    console.error('Admin update submission error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   DELETE /api/admin/submissions/:id
// @desc    Delete any submission
// @access  Admin
router.delete('/submissions/:id', async (req, res) => {
  try {
    const submission = await Submission.findById(req.params.id);
    if (!submission) {
      return res.status(404).json({ error: 'Submission not found' });
    }

    // Delete video file
    const fs = require('fs');
    if (submission.videoPath && fs.existsSync(submission.videoPath)) {
      fs.unlinkSync(submission.videoPath);
    }

    await submission.deleteOne();

    res.json({
      success: true,
      message: 'Submission deleted successfully'
    });
  } catch (error) {
    console.error('Admin delete submission error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/admin/users
// @desc    Get all users
// @access  Admin
router.get('/users', async (req, res) => {
  try {
    const { search, role, isActive, limit = 50, page = 1 } = req.query;

    const query = {};
    if (role) query.role = role;
    if (isActive !== undefined) query.isActive = isActive === 'true';
    if (search) {
      query.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } }
      ];
    }

    const skip = (page - 1) * limit;

    const users = await User.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit))
      .skip(skip)
      .select('-password')
      .lean();

    const total = await User.countDocuments(query);

    res.json({
      success: true,
      count: users.length,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / limit),
      results: users
    });
  } catch (error) {
    console.error('Admin get users error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   PUT /api/admin/users/:id
// @desc    Update user (role, status)
// @access  Admin
router.put('/users/:id', async (req, res) => {
  try {
    const { role, isActive } = req.body;

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (role) user.role = role;
    if (isActive !== undefined) user.isActive = isActive;

    await user.save();

    res.json({
      success: true,
      message: 'User updated successfully',
      user
    });
  } catch (error) {
    console.error('Admin update user error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   POST /api/admin/export
// @desc    Export submissions to CSV
// @access  Admin
router.post('/export', async (req, res) => {
  try {
    const { test, status, startDate, endDate } = req.body;

    const query = {};
    if (test) query.test = test;
    if (status) query.status = status;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const submissions = await Submission.find(query)
      .populate('user', 'name email organization')
      .sort({ createdAt: -1 })
      .lean();

    // Convert to CSV
    const csv = convertToCSV(submissions);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=submissions-${Date.now()}.csv`);
    res.send(csv);
  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Helper function to convert submissions to CSV
function convertToCSV(submissions) {
  const headers = ['ID', 'Email', 'Name', 'Test', 'Score', 'Status', 'Cheat Flag', 'Date'];
  const rows = submissions.map(s => [
    s._id,
    s.email,
    s.user?.name || 'N/A',
    s.test,
    s.score || 0,
    s.status,
    s.cheatFlag ? 'Yes' : 'No',
    new Date(s.createdAt).toLocaleString()
  ]);

  return [headers, ...rows].map(row => row.join(',')).join('\n');
}

// Helper function to send email notification
async function sendResultEmail(submission) {
  const transporter = nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE || 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD
    }
  });

  const statusText = submission.status === 'approved' ? 'Approved ✅' : 'Reviewed';
  
  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: submission.email,
    subject: `Test Result: ${submission.test}`,
    html: `
      <h2>Your submission has been ${statusText}</h2>
      <p><strong>Test:</strong> ${submission.test}</p>
      <p><strong>Score:</strong> ${submission.score}</p>
      <p><strong>Status:</strong> ${submission.status}</p>
      ${submission.notes ? `<p><strong>Notes:</strong> ${submission.notes}</p>` : ''}
      <p>Thank you for using SIH Sports Assessment!</p>
    `
  });
}

module.exports = router;