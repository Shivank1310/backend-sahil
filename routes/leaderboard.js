const express = require('express');
const router = express.Router();
const Submission = require('../models/Submission');
const User = require('../models/User');

// @route   GET /api/leaderboard/:test
// @desc    Get leaderboard for specific test
// @access  Public
router.get('/:test', async (req, res) => {
  try {
    const { test } = req.params;
    const { limit = 100, period = 'all' } = req.query;

    const validTests = ['vertical_jump', 'situps', 'shuttle_run'];
    if (!validTests.includes(test)) {
      return res.status(400).json({ error: 'Invalid test type' });
    }

    // Build date filter based on period
    const query = { 
      test, 
      status: 'approved',
      isPublic: true 
    };

    if (period !== 'all') {
      const now = new Date();
      let startDate;
      
      switch(period) {
        case 'today':
          startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          break;
        case 'week':
          startDate = new Date(now.setDate(now.getDate() - 7));
          break;
        case 'month':
          startDate = new Date(now.setMonth(now.getMonth() - 1));
          break;
      }
      
      if (startDate) {
        query.createdAt = { $gte: startDate };
      }
    }

    // Get best submissions per user
    const leaderboard = await Submission.aggregate([
      { $match: query },
      { $sort: { score: -1 } },
      { $group: {
          _id: '$user',
          bestScore: { $first: '$score' },
          submissionId: { $first: '$_id' },
          test: { $first: '$test' },
          metrics: { $first: '$metrics' },
          createdAt: { $first: '$createdAt' }
        }
      },
      { $sort: { bestScore: -1 } },
      { $limit: parseInt(limit) },
      { $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: '$user' },
      { $project: {
          _id: 0,
          rank: 0,
          userId: '$_id',
          name: '$user.name',
          email: '$user.email',
          organization: '$user.organization',
          score: '$bestScore',
          metrics: 1,
          submissionId: 1,
          createdAt: 1
        }
      }
    ]);

    // Add rank
    leaderboard.forEach((entry, index) => {
      entry.rank = index + 1;
    });

    res.json({
      success: true,
      test,
      period,
      count: leaderboard.length,
      leaderboard
    });
  } catch (error) {
    console.error('Leaderboard error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/leaderboard/user/:userId
// @desc    Get user's rank in leaderboard
// @access  Public
router.get('/user/:userId/rank', async (req, res) => {
  try {
    const { userId } = req.params;
    const { test } = req.query;

    if (!test) {
      return res.status(400).json({ error: 'Test type is required' });
    }

    // Get user's best score
    const userBest = await Submission.findOne({
      user: userId,
      test,
      status: 'approved'
    }).sort({ score: -1 });

    if (!userBest) {
      return res.json({
        success: true,
        hasSubmission: false,
        message: 'No approved submissions found'
      });
    }

    // Count how many users have better score
    const betterScores = await Submission.aggregate([
      { $match: { 
          test, 
          status: 'approved',
          score: { $gt: userBest.score }
        }
      },
      { $group: { _id: '$user' } },
      { $count: 'count' }
    ]);

    const rank = (betterScores[0]?.count || 0) + 1;

    // Get total participants
    const totalParticipants = await Submission.aggregate([
      { $match: { test, status: 'approved' } },
      { $group: { _id: '$user' } },
      { $count: 'count' }
    ]);

    const total = totalParticipants[0]?.count || 0;
    const percentile = total > 0 ? ((total - rank + 1) / total * 100).toFixed(1) : 0;

    res.json({
      success: true,
      hasSubmission: true,
      rank,
      totalParticipants: total,
      percentile,
      score: userBest.score,
      test
    });
  } catch (error) {
    console.error('User rank error:', error);
    res.status(500).json({ error: error.message });
  }
});

// @route   GET /api/leaderboard/stats/overview
// @desc    Get overall leaderboard statistics
// @access  Public
router.get('/stats/overview', async (req, res) => {
  try {
    const tests = ['vertical_jump', 'situps', 'shuttle_run'];
    const stats = {};

    for (const test of tests) {
      const topScore = await Submission.findOne({ 
        test, 
        status: 'approved' 
      }).sort({ score: -1 });

      const avgScore = await Submission.aggregate([
        { $match: { test, status: 'approved' } },
        { $group: { _id: null, avg: { $avg: '$score' } } }
      ]);

      const totalSubmissions = await Submission.countDocuments({ 
        test, 
        status: 'approved' 
      });

      stats[test] = {
        topScore: topScore?.score || 0,
        avgScore: avgScore[0]?.avg || 0,
        totalSubmissions,
        topPerformer: topScore ? {
          name: topScore.email.split('@')[0],
          score: topScore.score
        } : null
      };
    }

    res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error('Leaderboard stats error:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;