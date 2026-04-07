const mongoose = require('mongoose');

const DrugIndexSchema = new mongoose.Schema({
  pharmacyId: { type: mongoose.Schema.Types.ObjectId, ref: 'PharmacySource', required: true },
  drugName: { type: String, required: true },
  genericName: { type: String },
  aliases: [String],
  quantity: { type: Number, default: 0 },
  inStock: { type: Boolean, default: true },
  lastUpdated: { type: Date, default: Date.now }
});

DrugIndexSchema.index({ pharmacyId: 1, drugName: 1 }, { unique: true });
DrugIndexSchema.index({ drugName: 'text', aliases: 'text' });

module.exports = mongoose.model('DrugIndex', DrugIndexSchema);
