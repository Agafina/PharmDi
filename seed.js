require('dotenv').config();
// Override DNS to use Google's public resolvers — local DNS blocks MongoDB SRV lookups
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);

const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('./models/User');
const PharmacySource = require('./models/PharmacySource');
const DrugIndex = require('./models/DrugIndex');
const SearchTransaction = require('./models/SearchTransaction');
const RegionalDemand = require('./models/RegionalDemand');
const { syncPharmacy } = require('./connector');
const { runAggregation } = require('./jobs/aggregateDemand');

const PHARMACIES = [
  // Douala — Littoral
  { name: 'Pharmacie Bonanjo', address: 'Bonanjo, Douala', city: 'Douala', region: 'Littoral', phone: '+237 699 000 001', location: { type: 'Point', coordinates: [9.6966, 4.0494] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Akwa', address: 'Akwa, Douala', city: 'Douala', region: 'Littoral', phone: '+237 699 000 002', location: { type: 'Point', coordinates: [9.7010, 4.0520] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Bali', address: 'Bali, Douala', city: 'Douala', region: 'Littoral', phone: '+237 699 000 003', location: { type: 'Point', coordinates: [9.6890, 4.0610] }, isOpen: false, sourceType: 'mock' },
  { name: 'Pharmacie Bonapriso', address: 'Bonapriso, Douala', city: 'Douala', region: 'Littoral', phone: '+237 699 000 004', location: { type: 'Point', coordinates: [9.6850, 4.0440] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Deido', address: 'Deido, Douala', city: 'Douala', region: 'Littoral', phone: '+237 699 000 005', location: { type: 'Point', coordinates: [9.7100, 4.0680] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Makepe', address: 'Makepe, Douala', city: 'Douala', region: 'Littoral', phone: '+237 699 000 006', location: { type: 'Point', coordinates: [9.7350, 4.0850] }, isOpen: true, sourceType: 'mock' },
  // Buea — South West
  { name: 'Pharmacie Molyko', address: 'Molyko, Buea', city: 'Buea', region: 'South West', phone: '+237 699 000 007', location: { type: 'Point', coordinates: [9.2432, 4.1527] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Great Soppo', address: 'Great Soppo, Buea', city: 'Buea', region: 'South West', phone: '+237 699 000 008', location: { type: 'Point', coordinates: [9.2510, 4.1480] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Bonduma', address: 'Bonduma, Buea', city: 'Buea', region: 'South West', phone: '+237 699 000 009', location: { type: 'Point', coordinates: [9.2380, 4.1600] }, isOpen: false, sourceType: 'mock' },
  // Yaoundé — Centre
  { name: 'Pharmacie Bastos', address: 'Bastos, Yaoundé', city: 'Yaoundé', region: 'Centre', phone: '+237 699 000 010', location: { type: 'Point', coordinates: [11.5174, 3.8792] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Nlongkak', address: 'Nlongkak, Yaoundé', city: 'Yaoundé', region: 'Centre', phone: '+237 699 000 011', location: { type: 'Point', coordinates: [11.5050, 3.8650] }, isOpen: true, sourceType: 'mock' },
  { name: 'Pharmacie Mvog-Ada', address: 'Mvog-Ada, Yaoundé', city: 'Yaoundé', region: 'Centre', phone: '+237 699 000 012', location: { type: 'Point', coordinates: [11.5230, 3.8480] }, isOpen: true, sourceType: 'mock' },
];

const DRUGS = [
  'Paracetamol', 'Amoxicillin', 'Ibuprofen', 'Metronidazole',
  'Fluconazole', 'Ciprofloxacin', 'Omeprazole', 'Doxycycline',
  'Artesunate', 'Cotrimoxazole', 'Cetirizine', 'Albendazole',
  'Amlodipine', 'Metformin', 'Quinine', 'Diclofenac',
  'Zinc Sulfate', 'Vitamin C', 'ORS', 'Atenolol'
];

const CITIES = [
  { city: 'Douala', region: 'Littoral' },
  { city: 'Buea', region: 'South West' },
  { city: 'Yaoundé', region: 'Centre' },
];

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomPick(arr, n) {
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, n);
}

function dateNDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

async function seedSearchTransactions() {
  const existingCount = await SearchTransaction.countDocuments();
  if (existingCount > 0) {
    console.log(`[Seed] Skipping SearchTransaction seed (${existingCount} existing)`);
    return;
  }

  const transactions = [];
  for (let day = 0; day < 30; day++) {
    const txDate = dateNDaysAgo(day);
    const txCount = randomBetween(5, 15);
    for (let i = 0; i < txCount; i++) {
      const loc = CITIES[randomBetween(0, 2)];
      const searchedDrugs = randomPick(DRUGS, randomBetween(1, 4));
      const isExtended = Math.random() < 0.3;
      const notFound = Math.random() < 0.4 ? randomPick(searchedDrugs, 1) : [];
      transactions.push({
        userId: null,
        drugsSearched: searchedDrugs,
        fromCity: loc.city,
        fromRegion: loc.region,
        searchScope: isExtended ? 'extended' : 'local',
        amountPaid: isExtended ? 200 : 0,
        resultSummary: {
          totalPharmaciesFound: randomBetween(1, 6),
          allDrugsFoundLocally: notFound.length === 0,
          drugsNotFoundAnywhere: notFound
        },
        createdAt: txDate
      });
    }
  }
  await SearchTransaction.insertMany(transactions);
  console.log(`[Seed] Created ${transactions.length} SearchTransaction records`);
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('[Seed] Connected to MongoDB Atlas');

  // Users
  const existingAdmin = await User.findOne({ email: 'admin@pharmdi.cm' });
  if (!existingAdmin) {
    await User.create({
      fullName: 'PharmDi Admin',
      email: 'admin@pharmdi.cm',
      phone: '+237 699 999 000',
      passwordHash: await bcrypt.hash('Admin1234!', 10),
      role: 'admin',
      city: 'Douala',
      region: 'Littoral'
    });
    console.log('[Seed] Admin user created');
  }

  const existingPatient = await User.findOne({ email: 'patient@pharmdi.cm' });
  if (!existingPatient) {
    await User.create({
      fullName: 'Test Patient',
      email: 'patient@pharmdi.cm',
      phone: '+237 677 123 456',
      passwordHash: await bcrypt.hash('password123', 10),
      role: 'patient',
      city: 'Buea',
      region: 'South West'
    });
    console.log('[Seed] Test patient created');
  }

  // Pharmacies
  let pharmacySources = await PharmacySource.find({ sourceType: 'mock' });
  if (pharmacySources.length === 0) {
    pharmacySources = await PharmacySource.insertMany(PHARMACIES);
    console.log(`[Seed] Created ${pharmacySources.length} pharmacies`);
  } else {
    console.log(`[Seed] Skipping pharmacy seed (${pharmacySources.length} existing)`);
  }

  // Sync DrugIndex via mockAdapter
  const existingDrugCount = await DrugIndex.countDocuments();
  if (existingDrugCount === 0) {
    console.log('[Seed] Syncing drug inventory via mockAdapter...');
    for (const ps of pharmacySources) {
      await syncPharmacy(ps);
    }
    const total = await DrugIndex.countDocuments();
    console.log(`[Seed] DrugIndex populated: ${total} entries`);
  } else {
    console.log(`[Seed] Skipping DrugIndex seed (${existingDrugCount} existing)`);
  }

  // SearchTransactions
  await seedSearchTransactions();

  // Aggregate demand from all historical data (including seeded transactions)
  const existingDemand = await RegionalDemand.countDocuments();
  if (existingDemand === 0) {
    console.log('[Seed] Aggregating demand data from all transactions...');
    await runAggregation({ since: null }); // null = all time
    const demandCount = await RegionalDemand.countDocuments();
    console.log(`[Seed] RegionalDemand populated: ${demandCount} entries`);
  } else {
    console.log(`[Seed] Skipping demand aggregation (${existingDemand} existing)`);
  }

  console.log('[Seed] Done ✓');
  process.exit(0);
}

main().catch(err => {
  console.error('[Seed] Error:', err);
  process.exit(1);
});
