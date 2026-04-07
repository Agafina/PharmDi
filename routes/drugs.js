const express = require('express');
const router = express.Router();
const DrugIndex = require('../models/DrugIndex');

// GET /api/drugs/autocomplete?q=
router.get('/autocomplete', async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (!q) return res.json([]);

    const regex = new RegExp(q, 'i');

    // Search drugName and aliases
    const results = await DrugIndex.find({
      $or: [
        { drugName: regex },
        { aliases: regex }
      ]
    }).distinct('drugName');

    // Return unique drug names up to 10
    const unique = [...new Set(results)].slice(0, 10);
    res.json(unique);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
