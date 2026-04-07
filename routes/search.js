const express = require('express');
const router = express.Router();
const PharmacySource = require('../models/PharmacySource');
const DrugIndex = require('../models/DrugIndex');
const Payment = require('../models/Payment');
const SearchTransaction = require('../models/SearchTransaction');

// Haversine distance in km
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

// Resolve drug names including aliases → canonical drugName
async function resolveDrugNames(drugs) {
  const resolved = new Set();
  for (const drug of drugs) {
    const regex = new RegExp(`^${drug.trim()}$`, 'i');
    const matches = await DrugIndex.find({
      $or: [{ drugName: regex }, { aliases: regex }]
    }).distinct('drugName');
    if (matches.length > 0) {
      matches.forEach(m => resolved.add(m));
    } else {
      // Keep original if no match found
      resolved.add(drug.trim());
    }
  }
  return [...resolved];
}

async function findAlternativesForDrug(pharmacy, drugName) {
  const term = drugName.replace(/[-\s]+/g, '.*');
  const regex = new RegExp(term, 'i');
  const docs = await DrugIndex.find({
    pharmacyId: pharmacy._id,
    inStock: true,
    $or: [
      { drugName: { $regex: regex } },
      { aliases: { $regex: regex } },
      { genericName: { $regex: regex } }
    ]
  }).limit(3);
  return [...new Set(docs.map(d => d.drugName))];
}

async function findGlobalAlternatives(drugName) {
  const term = drugName.replace(/[-\s]+/g, '.*');
  const regex = new RegExp(term, 'i');
  const docs = await DrugIndex.find({
    inStock: true,
    $or: [
      { drugName: { $regex: regex } },
      { aliases: { $regex: regex } },
      { genericName: { $regex: regex } }
    ]
  }).limit(4);
  return [...new Set(docs.map(d => d.drugName))];
}

// POST /api/search
router.post('/', async (req, res) => {
  try {
    const { drugs, userLat, userLng, userCity, userRegion, searchScope, paymentRef } = req.body;

    if (!drugs || !Array.isArray(drugs) || drugs.length === 0) {
      return res.status(400).json({ message: 'drugs[] is required' });
    }

    // Resolve canonical names
    const resolvedDrugs = await resolveDrugNames(drugs);

    let pharmacies = [];

    if (searchScope === 'extended') {
      // Verify payment
      if (!paymentRef) {
        return res.json({ requiresPayment: true, amount: 200, currency: 'XAF' });
      }
      const payment = await Payment.findOne({ reference: paymentRef, status: 'confirmed' });
      if (!payment) {
        return res.json({ requiresPayment: true, amount: 200, currency: 'XAF' });
      }
      pharmacies = await PharmacySource.find({});
    } else if (userLat && userLng && typeof userLat === 'number' && typeof userLng === 'number') {
      // Local: within 15km using $near only if coordinates are valid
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
      // Fallback: region-based search when no coordinates
      const query = {};
      if (userCity) query.city = { $regex: userCity, $options: 'i' };
      if (userRegion) query.region = { $regex: userRegion, $options: 'i' };
      pharmacies = await PharmacySource.find(query);
    } else {
      // Last resort: return all pharmacies
      pharmacies = await PharmacySource.find({});
    }

    // For each pharmacy, find matched/missing drugs and possible alternatives
    const results = [];
    for (const pharmacy of pharmacies) {
      const drugDocs = await DrugIndex.find({
        pharmacyId: pharmacy._id,
        drugName: { $in: resolvedDrugs },
        inStock: true
      });
      const matchedDrugs = drugDocs.map(d => d.drugName);
      const missingDrugs = resolvedDrugs.filter(d => !matchedDrugs.includes(d));
      const alternatives = [];

      for (const missingDrug of missingDrugs) {
        const options = await findAlternativesForDrug(pharmacy, missingDrug);
        if (options.length > 0) {
          alternatives.push({ drug: missingDrug, options });
        }
      }

      const coordinates = pharmacy.location?.coordinates || [0, 0];
      const [pLng, pLat] = coordinates;
      const distance = (userLat && userLng && pLng && pLat)
        ? Math.round(haversineKm(userLat, userLng, pLat, pLng) * 10) / 10
        : null;

      results.push({
        id: pharmacy._id,
        name: pharmacy.name,
        address: pharmacy.address,
        city: pharmacy.city,
        region: pharmacy.region,
        phone: pharmacy.phone,
        distance,
        isOpen: pharmacy.isOpen,
        coordinates: { lat: pLat, lng: pLng },
        matchedDrugs,
        missingDrugs,
        alternatives,
        matchCount: matchedDrugs.length
      });
    }

    // Sort: matchCount DESC, distance ASC
    results.sort((a, b) => {
      if (b.matchCount !== a.matchCount) return b.matchCount - a.matchCount;
      return (a.distance ?? Infinity) - (b.distance ?? Infinity);
    });

    // Split route: best 2-pharmacy combo covering all drugs
    let splitRoute = null;
    const hasAllDrugs = results.some(r => r.missingDrugs.length === 0);
    if (!hasAllDrugs && resolvedDrugs.length > 1 && results.length >= 2) {
      let bestCombo = null;
      let bestScore = Infinity;

      for (let i = 0; i < results.length && i < 20; i++) {
        for (let j = i + 1; j < results.length && j < 20; j++) {
          const a = results[i];
          const b = results[j];
          const combined = new Set([...a.matchedDrugs, ...b.matchedDrugs]);
          const coversAll = resolvedDrugs.every(d => combined.has(d));
          if (coversAll) {
            const totalDist = (a.distance ?? 0) + (b.distance ?? 0);
            if (totalDist < bestScore) {
              bestScore = totalDist;
              bestCombo = { a, b, totalDist };
            }
          }
        }
      }

      if (bestCombo) {
        const stop1Coords = bestCombo.a.coordinates || { lat: 0, lng: 0 };
        const stop2Coords = bestCombo.b.coordinates || { lat: 0, lng: 0 };
        splitRoute = {
          stop1: {
            pharmacyName: bestCombo.a.name,
            city: bestCombo.a.city,
            coordinates: stop1Coords,
            drugs: Array.isArray(bestCombo.a.matchedDrugs) ? bestCombo.a.matchedDrugs : []
          },
          stop2: {
            pharmacyName: bestCombo.b.name,
            city: bestCombo.b.city,
            coordinates: stop2Coords,
            drugs: [...new Set([
              ...(Array.isArray(bestCombo.b.matchedDrugs) ? bestCombo.b.matchedDrugs : []),
              ...(Array.isArray(bestCombo.b.missingDrugs) ? bestCombo.b.missingDrugs.filter(d => !bestCombo.a.matchedDrugs.includes(d)) : [])
            ])]
          },
          totalDistanceKm: Math.round(bestCombo.totalDist * 10) / 10
        };
      }
    }

    // Drugs with zero matches across all pharmacies
    const drugsNotFoundAnywhere = resolvedDrugs.filter(
      d => !results.some(r => r.matchedDrugs.includes(d))
    );

    const globalAlternatives = [];
    for (const missingDrug of drugsNotFoundAnywhere) {
      const options = await findGlobalAlternatives(missingDrug);
      if (options.length > 0) {
        globalAlternatives.push({ drug: missingDrug, options });
      }
    }

    const bestFullPharmacy = results.find(r => r.missingDrugs.length === 0) || null;

    // Save SearchTransaction
    await SearchTransaction.create({
      userId: req.user?.id || null,
      drugsSearched: drugs,
      fromCity: userCity,
      fromRegion: userRegion,
      searchScope: searchScope || 'local',
      amountPaid: searchScope === 'extended' ? 200 : 0,
      resultSummary: {
        totalPharmaciesFound: results.length,
        allDrugsFoundLocally: bestFullPharmacy !== null,
        drugsNotFoundAnywhere
      }
    });

    res.json({
      pharmacies: results,
      splitRoute,
      bestFullPharmacy,
      drugsNotFoundAnywhere,
      globalAlternatives,
      summaryText: bestFullPharmacy
        ? `Good news: ${bestFullPharmacy.name} has all requested drugs.`
        : `No single pharmacy has all drugs. We found the best route and alternative options.`
    });
  } catch (err) {
    console.error('[Search] Error:', err);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
