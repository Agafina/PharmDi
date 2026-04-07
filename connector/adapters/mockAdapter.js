// ================================================================
// MOCK ADAPTER — Returns hardcoded inventory for testing
// Used by all 12 seed pharmacies (sourceType: "mock")
// ================================================================

const DRUG_CATALOGUE = [
  { drugName: 'Paracetamol', genericName: 'Paracetamol', aliases: ['Doliprane', 'Panadol', 'Efferalgan'] },
  { drugName: 'Amoxicillin', genericName: 'Amoxicillin', aliases: ['Amoxil', 'Clamoxyl', 'Flemoxin'] },
  { drugName: 'Ibuprofen', genericName: 'Ibuprofen', aliases: ['Brufen', 'Advil', 'Nurofen'] },
  { drugName: 'Metronidazole', genericName: 'Metronidazole', aliases: ['Flagyl', 'Metrogyl'] },
  { drugName: 'Fluconazole', genericName: 'Fluconazole', aliases: ['Lomexin', 'Diflucan'] },
  { drugName: 'Ciprofloxacin', genericName: 'Ciprofloxacin', aliases: ['Ciproxin', 'Cifran'] },
  { drugName: 'Omeprazole', genericName: 'Omeprazole', aliases: ['Mopral', 'Losec'] },
  { drugName: 'Doxycycline', genericName: 'Doxycycline', aliases: ['Vibramycin', 'Doxin'] },
  { drugName: 'Artesunate', genericName: 'Artesunate', aliases: ['Arsumax', 'Artecef'] },
  { drugName: 'Cotrimoxazole', genericName: 'Cotrimoxazole', aliases: ['Bactrim', 'Septrin'] },
  { drugName: 'Cetirizine', genericName: 'Cetirizine', aliases: ['Zyrtec', 'Reactine'] },
  { drugName: 'Albendazole', genericName: 'Albendazole', aliases: ['Zentel', 'Albenza'] },
  { drugName: 'Amlodipine', genericName: 'Amlodipine', aliases: ['Amlor', 'Norvasc'] },
  { drugName: 'Metformin', genericName: 'Metformin', aliases: ['Glucophage'] },
  { drugName: 'Quinine', genericName: 'Quinine', aliases: ['Quinimax', 'Quinbisul'] },
  { drugName: 'Diclofenac', genericName: 'Diclofenac', aliases: ['Voltaren', 'Cataflam'] },
  { drugName: 'Zinc Sulfate', genericName: 'Zinc Sulfate', aliases: ['Zinc', 'Zincovit'] },
  { drugName: 'Vitamin C', genericName: 'Ascorbic Acid', aliases: ['Ascorbic Acid', 'Cevitt'] },
  { drugName: 'ORS', genericName: 'Oral Rehydration Salts', aliases: ['Oral Rehydration Salts', 'Orasel'] },
  { drugName: 'Atenolol', genericName: 'Atenolol', aliases: ['Tenormin'] },
];

// Returns drugs available for a given pharmacy based on its city/region
async function fetchInventory(pharmacySource) {
  const city = (pharmacySource.city || '').toLowerCase();
  const region = (pharmacySource.region || '').toLowerCase();

  const isDouala = region === 'littoral';
  const isBuea = region === 'south west';
  const isYaounde = region === 'centre';

  // All pharmacies carry these
  const allDrugs = ['Paracetamol', 'Amoxicillin', 'Ibuprofen', 'Metronidazole', 'Cotrimoxazole', 'ORS', 'Vitamin C'];
  // Douala + Buea
  const doualaBuea = ['Artesunate', 'Quinine', 'Omeprazole', 'Cetirizine', 'Doxycycline'];
  // Douala only
  const doualaOnly = ['Ciprofloxacin', 'Diclofenac', 'Zinc Sulfate'];
  // Yaoundé only
  const yaoundeOnly = ['Fluconazole', 'Albendazole', 'Amlodipine', 'Metformin', 'Atenolol'];

  let availableDrugs = [...allDrugs];
  if (isDouala || isBuea) availableDrugs = availableDrugs.concat(doualaBuea);
  if (isDouala) availableDrugs = availableDrugs.concat(doualaOnly);
  if (isYaounde) availableDrugs = availableDrugs.concat(yaoundeOnly);

  return DRUG_CATALOGUE
    .filter(d => availableDrugs.includes(d.drugName))
    .map(d => ({
      drugName: d.drugName,
      genericName: d.genericName,
      aliases: d.aliases,
      quantity: Math.floor(Math.random() * 100) + 10,
      inStock: true
    }));
}

module.exports = { fetchInventory };
