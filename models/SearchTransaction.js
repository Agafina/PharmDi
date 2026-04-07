const mongoose = require('mongoose');

const SearchTransactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  drugsSearched: [String],
  fromCity: { type: String },
  fromRegion: { type: String },
  searchScope: { type: String, enum: ['local', 'extended'] },
  amountPaid: { type: Number, default: 0 },
  resultSummary: {
    totalPharmaciesFound: { type: Number },
    allDrugsFoundLocally: { type: Boolean },
    drugsNotFoundAnywhere: [String]
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('SearchTransaction', SearchTransactionSchema);
