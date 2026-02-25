// server_utils.js - Server-side verification utilities

function simpleServerVerify(analysis) {
  const out = { suspicious: false, reasons: [] };
  
  if (!analysis) {
    out.reasons.push('No analysis data provided');
    return out;
  }

  // Check if client-side flagged as suspicious
  if (analysis.cheat && analysis.cheat.suspicious) {
    out.suspicious = true;
    out.reasons.push('Client-side flagged as suspicious');
  }

  // Validate metrics based on test type
  if (analysis.test === 'vertical_jump') {
    const estimatedJump = parseFloat(analysis.metrics?.estimatedJumpMeters || 0);
    
    // Check for unrealistic jump height (world record is ~1.5m)
    if (estimatedJump > 3.0) {
      out.suspicious = true;
      out.reasons.push('Jump height exceeds realistic limit (>3m)');
    }
    
    if (estimatedJump < 0) {
      out.suspicious = true;
      out.reasons.push('Negative jump height detected');
    }
  }

  if (analysis.test === 'situps') {
    const situpCount = parseInt(analysis.metrics?.situp_count || 0);
    
    // World record is around 150 in 1 minute
    if (situpCount > 200) {
      out.suspicious = true;
      out.reasons.push('Unrealistic situp count (>200)');
    }
    
    if (situpCount < 0) {
      out.suspicious = true;
      out.reasons.push('Negative situp count detected');
    }
  }

  if (analysis.test === 'shuttle_run') {
    const seconds = parseInt(analysis.metrics?.estimated_seconds || 0);
    
    // Typical shuttle run takes 40-60 seconds
    if (seconds < 10) {
      out.suspicious = true;
      out.reasons.push('Unrealistically fast time (<10s)');
    }
    
    if (seconds > 180) {
      out.suspicious = true;
      out.reasons.push('Unrealistically slow time (>3 minutes)');
    }
  }

  // Check video duration if available
  if (analysis.videoDuration) {
    if (analysis.videoDuration < 2) {
      out.suspicious = true;
      out.reasons.push('Video too short (<2 seconds)');
    }
    
    if (analysis.videoDuration > 300) {
      out.suspicious = true;
      out.reasons.push('Video too long (>5 minutes)');
    }
  }

  // Check confidence scores
  if (analysis.metrics?.confidence_summary) {
    const lowConfRatio = parseFloat(analysis.metrics.confidence_summary.low_conf_ratio || 0);
    
    if (lowConfRatio > 0.5) {
      out.suspicious = true;
      out.reasons.push('High proportion of low-confidence frames (>50%)');
    }
  }

  // If no issues found
  if (out.reasons.length === 0 || !out.suspicious) {
    out.reasons = ['Verification passed'];
    out.suspicious = false;
  }

  return out;
}

// Calculate score based on test type and metrics
function calculateScore(test, metrics) {
  let score = 0;

  switch(test) {
    case 'vertical_jump':
      // Score based on jump height in meters (multiplied by 100)
      score = Math.round((metrics?.estimatedJumpMeters || 0) * 100);
      break;

    case 'situps':
      // Score is number of situps
      score = metrics?.situp_count || 0;
      break;

    case 'shuttle_run':
      // Score inversely proportional to time (faster = higher score)
      const seconds = metrics?.estimated_seconds || 999;
      score = Math.max(0, Math.round(1000 - seconds * 10));
      break;

    default:
      score = 0;
  }

  return score;
}

// Validate submission data
function validateSubmission(data) {
  const errors = [];

  if (!data.email) {
    errors.push('Email is required');
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    errors.push('Invalid email format');
  }

  if (!data.test) {
    errors.push('Test type is required');
  } else if (!['vertical_jump', 'situps', 'shuttle_run', 'custom'].includes(data.test)) {
    errors.push('Invalid test type');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

module.exports = {
  simpleServerVerify,
  calculateScore,
  validateSubmission
};