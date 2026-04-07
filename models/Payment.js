const mongoose = require('mongoose');

const PaymentSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  amount: { type: Number, default: 200 },
  currency: { type: String, default: 'XAF' },
  searchRegion: { type: String },
  status: { type: String, enum: ['pending', 'confirmed'], default: 'pending' },
  reference: { type: String, unique: true, required: true },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Payment', PaymentSchema);
