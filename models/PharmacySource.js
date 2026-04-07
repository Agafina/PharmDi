const mongoose = require('mongoose');

const PharmacySourceSchema = new mongoose.Schema({
  name: { type: String, required: true },
  address: { type: String },
  city: { type: String },
  region: { type: String },
  phone: { type: String },
  location: {
    type: { type: String, default: 'Point' },
    coordinates: { type: [Number], required: true } // [longitude, latitude]
  },
  isOpen: { type: Boolean, default: true },
  sourceUri: { type: String },
  sourceType: {
    type: String,
    enum: ['mock', 'mongo', 'mysql', 'postgres', 'excel', 'api'],
    default: 'mock'
  },
  isVerified: { type: Boolean, default: false },
  lastSyncedAt: { type: Date },
  syncStatus: { type: String, enum: ['ok', 'error', 'never'], default: 'never' },
  syncError: { type: String }
});

PharmacySourceSchema.index({ location: '2dsphere' });

module.exports = mongoose.model('PharmacySource', PharmacySourceSchema);
