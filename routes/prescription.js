const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const Prescription = require('../models/Prescription');
const PharmacySource = require('../models/PharmacySource');
const DrugIndex = require('../models/DrugIndex');
const verifyToken = require('../middleware/verifyToken');
const processPrescription = require('../stubs/processPrescription');

// Helper: Haversine distance
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const storage = multer.diskStorage({
  destination: path.join(__dirname, '../uploads/prescriptions'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `rx_${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

// POST /api/prescription/upload
router.post('/upload', verifyToken, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'No image uploaded' });
    const imageUrl = `/uploads/prescriptions/${req.file.filename}`;
    const prescription = await Prescription.create({
      userId: req.user.id,
      imageUrl,
      llmStatus: 'pending'
    });
    // Non-blocking call to LLM stub
    processPrescription(prescription._id.toString());
    res.status(201).json({ prescriptionId: prescription._id });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/prescription/my
router.get('/my', verifyToken, async (req, res) => {
  try {
    const prescriptions = await Prescription.find({ userId: req.user.id })
      .sort({ uploadedAt: -1 });
    res.json(prescriptions);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/prescription/:id
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const prescription = await Prescription.findOne({
      _id: req.params.id,
      userId: req.user.id
    });
    if (!prescription) return res.status(404).json({ message: 'Prescription not found' });
    res.json({ prescription });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/prescription/:id/find-drugs
// Find pharmacies with extracted prescription drugs
router.post('/:id/find-drugs', verifyToken, async (req, res) => {
  try {
    const { userLat, userLng, userCity, userRegion } = req.body;

    const prescription = await Prescription.findOne({
      _id: req.params.id,
      userId: req.user.id
    });
    if (!prescription) return res.status(404).json({ message: 'Prescription not found' });
    if (!prescription.extractedDrugs || prescription.extractedDrugs.length === 0) {
      return res.json({ 
        pharmacies: [],
        message: 'No drugs extracted from prescription'
      });
    }

    const drugs = prescription.extractedDrugs;

    let pharmacies = [];

    // Search by location if available
    if (userLat && userLng && typeof userLat === 'number' && typeof userLng === 'number') {
      const MAX_DISTANCE_M = 15000;
      pharmacies = await PharmacySource.find({
        location: {
          $near: {
            $geometry: { type: 'Point', coordinates: [userLng, userLat] },
            $maxDistance: MAX_DISTANCE_M
          }
        }
      });
    } else if (userCity || userRegion) {
      // Fallback: region-based search
      const query = {};
      if (userCity) query.city = { $regex: userCity, $options: 'i' };
      if (userRegion) query.region = { $regex: userRegion, $options: 'i' };
      pharmacies = await PharmacySource.find(query);
    } else {
      // Last resort: return all
      pharmacies = await PharmacySource.find({});
    }

    // For each pharmacy, find matched/missing/alternative drugs
    const results = [];
    for (const pharmacy of pharmacies) {
      const drugDocs = await DrugIndex.find({
        pharmacyId: pharmacy._id,
        drugName: { $in: drugs },
        inStock: true
      });

      const matchedDrugs = drugDocs.map(d => d.drugName);
      const missingDrugs = drugs.filter(d => !matchedDrugs.includes(d));
      const alternatives = [];

      for (const missingDrug of missingDrugs) {
        const altDocs = await DrugIndex.find({
          pharmacyId: pharmacy._id,
          inStock: true,
          $or: [
            { drugName: { $regex: new RegExp(missingDrug, 'i') } },
            { aliases: { $regex: new RegExp(missingDrug, 'i') } },
            { genericName: { $regex: new RegExp(missingDrug, 'i') } }
          ]
        }).limit(2);
        if (altDocs.length > 0) {
          alternatives.push({
            for: missingDrug,
            options: [...new Set(altDocs.map(d => d.drugName))]
          });
        }
      }

      const coordinates = pharmacy.location?.coordinates || [0, 0];
      const [pLng, pLat] = coordinates;
      const distance = (userLat && userLng && pLng && pLat)
        ? Math.round(haversineKm(userLat, userLng, pLat, pLng) * 10) / 10
        : null;

      if (matchedDrugs.length > 0 || alternatives.length > 0) {
        results.push({
          id: pharmacy._id,
          name: pharmacy.name,
          address: pharmacy.address,
          city: pharmacy.city,
          region: pharmacy.region,
          phone: pharmacy.phone,
          distance,
          isOpen: pharmacy.isOpen,
          matchedDrugs,
          missingDrugs,
          alternatives
        });
      }
    }

    // Sort by distance
    results.sort((a, b) => {
      if (!a.distance) return 1;
      if (!b.distance) return -1;
      return a.distance - b.distance;
    });

    const drugsNotFoundAnywhere = drugs.filter(
      d => !results.some(r => r.matchedDrugs.includes(d))
    );

    const bestFullPharmacy = results.find(r => r.missingDrugs.length === 0) || null;
    const summaryText = bestFullPharmacy
      ? `Found a pharmacy with all ${drugs.length} drugs: ${bestFullPharmacy.name}`
      : `No single pharmacy has every drug. Showing the best route and alternatives.`;

    res.json({
      prescriptionId: prescription._id,
      extractedDrugs: drugs,
      pharmacies: results,
      summaryText,
      bestFullPharmacy,
      drugsNotFoundAnywhere
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
