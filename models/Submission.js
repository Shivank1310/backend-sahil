const mongoose = require('mongoose');

const SubmissionSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  email: {
    type: String,
    required: true
  },
  test: {
    type: String,
    required: true,
    enum: ['vertical_jump', 'situps', 'shuttle_run', 'custom']
  },
  analysis: {
    type: Object,
    required: false
  },
  metrics: {
    estimatedJumpMeters: Number,
    situp_count: Number,
    estimated_seconds: Number,
    avgConfidence: Number,
    customMetrics: Object
  },
  cheatFlag: {
    type: Boolean,
    default: false
  },
  videoPath: {
    type: String,
    default: null
  },
  thumbnailPath: {
    type: String,
    default: null
  },
  videoSize: {
    type: Number,
    default: 0
  },
  videoDuration: {
    type: Number,
    default: 0
  },
  status: {
    type: String,
    enum: ['pending', 'processed', 'approved', 'rejected'],
    default: 'pending'
  },
  serverVerification: {
    type: Object,
    default: null
  },
  reprocessMetrics: {
    type: Object,
    default: null
  },
  score: {
    type: Number,
    default: 0
  },
  rank: {
    type: Number,
    default: null
  },
  notes: {
    type: String,
    default: null
  },
  reviewedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null
  },
  reviewedAt: {
    type: Date,
    default: null
  },
  isPublic: {
    type: Boolean,
    default: true
  },
  tags: [{
    type: String
  }],
  location: {
    city: String,
    state: String,
    country: String
  },
  deviceInfo: {
    userAgent: String,
    platform: String
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
});

// Indexes for better query performance
SubmissionSchema.index({ user: 1, createdAt: -1 });
SubmissionSchema.index({ test: 1, score: -1 });
SubmissionSchema.index({ status: 1 });
SubmissionSchema.index({ createdAt: -1 });

// Update timestamp on save
SubmissionSchema.pre('save', function(next) {
  this.updatedAt = Date.now();
  next();
});

// Calculate score based on test type
SubmissionSchema.methods.calculateScore = function() {
  switch(this.test) {
    case 'vertical_jump':
      this.score = Math.round((this.metrics?.estimatedJumpMeters || 0) * 100);
      break;
    case 'situps':
      this.score = this.metrics?.situp_count || 0;
      break;
    case 'shuttle_run':
      const seconds = this.metrics?.estimated_seconds || 999;
      this.score = Math.max(0, 1000 - seconds * 10);
      break;
    default:
      this.score = 0;
  }
  return this.score;
};

module.exports = mongoose.model('Submission', SubmissionSchema);