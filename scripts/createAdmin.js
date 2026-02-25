require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');

async function createAdmin() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('✅ Connected to MongoDB');
    
    const existing = await User.findOne({ email: 'admin@test.com' });
    if (existing) {
      console.log('⚠️  Admin already exists!');
      console.log('📧 Email: admin@test.com');
      console.log('🔑 Password: admin123456');
      process.exit(0);
    }
    
    const admin = new User({
      name: 'Admin User',
      email: 'admin@test.com',
      password: 'admin123456',
      role: 'admin'
    });
    
    await admin.save();
    console.log('✅ Admin created successfully!');
    console.log('📧 Email: admin@test.com');
    console.log('🔑 Password: admin123456');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

createAdmin();