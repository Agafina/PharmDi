const mongoose = require('mongoose');

const RegionalDemandSchema = new mongoose.Schema({
  region: { type: String, required: true },
  city: { type: String, required: true },
  drugName: { type: String, required: true },
  period: { type: String, required: true }, // "YYYY-MM"
  searchCount: { type: Number, default: 0 },
  foundLocallyCount: { type: Number, default: 0 },
  notFoundCount: { type: Number, default: 0 },
  extendedSearchCount: { type: Number, default: 0 },
  lastUpdated: { type: Date, default: Date.now }
});

RegionalDemandSchema.index(
  { region: 1, city: 1, drugName: 1, period: 1 },
  { unique: true }
);

module.exports = mongoose.model('RegionalDemand', RegionalDemandSchema);
