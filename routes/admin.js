const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const PharmacySource = require('../models/PharmacySource');
const SearchTransaction = require('../models/SearchTransaction');
const RegionalDemand = require('../models/RegionalDemand');
const Payment = require('../models/Payment');
const verifyToken = require('../middleware/verifyToken');
const checkRole = require('../middleware/checkRole');
const { runAggregation } = require('../jobs/aggregateDemand');

const adminGuard = [verifyToken, checkRole('admin')];

// GET /api/admin/overview
router.get('/overview', adminGuard, async (req, res) => {
  try {
    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalPharmacies,
      connectedPharmacies,
      mockPharmacies,
      totalPatients,
      totalSearches,
      paidSearches,
      revenueResult,
      searchesLast30
    ] = await Promise.all([
      PharmacySource.countDocuments(),
      PharmacySource.countDocuments({ sourceType: { $ne: 'mock' } }),
      PharmacySource.countDocuments({ sourceType: 'mock' }),
      User.countDocuments({ role: 'patient' }),
      SearchTransaction.countDocuments(),
      SearchTransaction.countDocuments({ searchScope: 'extended' }),
      Payment.aggregate([
        { $match: { status: 'confirmed' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]),
      SearchTransaction.countDocuments({ createdAt: { $gte: thirtyDaysAgo } })
    ]);

    const byRegionRaw = await PharmacySource.aggregate([
      { $group: { _id: '$region', count: { $sum: 1 } } },
      { $project: { region: '$_id', count: 1, _id: 0 } }
    ]);

    res.json({
      totalPharmacies,
      connectedPharmacies,
      mockPharmacies,
      pharmaciesByRegion: byRegionRaw,
      totalPatients,
      totalSearches,
      totalPaidSearches: paidSearches,
      totalRevenue: revenueResult[0]?.total ?? 0,
      searchesLast30Days: searchesLast30
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/admin/pharmacies
router.get('/pharmacies', adminGuard, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const filter = {};
    if (req.query.region) filter.region = new RegExp(req.query.region, 'i');
    if (req.query.syncStatus) filter.syncStatus = req.query.syncStatus;

    const [docs, total] = await Promise.all([
      PharmacySource.find(filter)
        .select('name city region sourceType syncStatus lastSyncedAt syncError isVerified')
        .skip((page - 1) * limit)
        .limit(limit),
      PharmacySource.countDocuments(filter)
    ]);

    res.json({ data: docs, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/admin/demand
router.get('/demand', adminGuard, async (req, res) => {
  try {
    const filter = {};
    if (req.query.region) filter.region = new RegExp(req.query.region, 'i');
    if (req.query.city) filter.city = new RegExp(req.query.city, 'i');
    if (req.query.period) filter.period = req.query.period;
    if (req.query.drug) filter.drugName = new RegExp(req.query.drug, 'i');

    const docs = await RegionalDemand.find(filter).sort({ searchCount: -1 }).limit(200);
    res.json(docs);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/admin/demand/top
router.get('/demand/top', adminGuard, async (req, res) => {
  try {
    const filter = {};
    if (req.query.region) filter.region = new RegExp(req.query.region, 'i');
    if (req.query.period) filter.period = req.query.period;

    const docs = await RegionalDemand.find(filter).sort({ searchCount: -1 }).limit(10);
    res.json(docs);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/admin/demand/gaps
router.get('/demand/gaps', adminGuard, async (req, res) => {
  try {
    const filter = { notFoundCount: { $gt: 0 } };
    if (req.query.region) filter.region = new RegExp(req.query.region, 'i');
    if (req.query.city) filter.city = new RegExp(req.query.city, 'i');
    if (req.query.period) filter.period = req.query.period;

    const docs = await RegionalDemand.find(filter).sort({ notFoundCount: -1 }).limit(100);

    const withRate = docs.map(d => ({
      ...d.toObject(),
      gapRate: d.searchCount > 0 ? Math.round((d.notFoundCount / d.searchCount) * 100) : 0
    }));

    res.json(withRate);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/admin/searches
router.get('/searches', adminGuard, async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const filter = {};
    if (req.query.region) filter.fromRegion = new RegExp(req.query.region, 'i');
    if (req.query.scope) filter.searchScope = req.query.scope;

    const [docs, total] = await Promise.all([
      SearchTransaction.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      SearchTransaction.countDocuments(filter)
    ]);
    res.json({ data: docs, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/admin/revenue
router.get('/revenue', adminGuard, async (req, res) => {
  try {
    const result = await Payment.aggregate([
      { $match: { status: 'confirmed' } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
          totalXAF: { $sum: '$amount' },
          searchCount: { $sum: 1 }
        }
      },
      { $project: { period: '$_id', totalXAF: 1, searchCount: 1, _id: 0 } },
      { $sort: { period: 1 } }
    ]);
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/admin/create
router.post('/create', adminGuard, async (req, res) => {
  try {
    const { fullName, email, password } = req.body;
    if (!fullName || !email || !password)
      return res.status(400).json({ message: 'fullName, email, password required' });
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) return res.status(409).json({ message: 'Email already in use' });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await User.create({ fullName, email, passwordHash, role: 'admin' });
    res.status(201).json({ id: user._id, fullName: user.fullName, email: user.email, role: user.role });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/admin/demand/aggregate — manual trigger
// Pass ?allTime=true to aggregate all historical data (not just last 25h)
router.post('/demand/aggregate', adminGuard, async (req, res) => {
  try {
    const opts = req.query.allTime === 'true' ? { since: null } : {};
    await runAggregation(opts);
    res.json({ message: 'Demand aggregation completed' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
