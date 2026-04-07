require('dotenv').config();
const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['8.8.8.8', '8.8.4.4', '1.1.1.1']);

const mongoose = require('mongoose');
const DrugIndex = require('./models/DrugIndex');
const PharmacySource = require('./models/PharmacySource');

async function testSearch(drugName) {
  console.log(`\n🔍 Testing search for: "${drugName}"`);
  console.log('─'.repeat(50));

  // Autocomplete test
  const regex = new RegExp(drugName, 'i');
  const autocomplete = await DrugIndex.find({
    $or: [{ drugName: regex }, { aliases: regex }]
  }).distinct('drugName');
  const suggestions = [...new Set(autocomplete)].slice(0, 10);
  console.log(`💊 Autocomplete suggestions (${suggestions.length}):`);
  suggestions.forEach(s => console.log(`   • ${s}`));

  // Full search — find pharmacies that stock this drug
  const entries = await DrugIndex.find({ drugName: regex, inStock: true })
    .populate('pharmacyId');

  if (!entries.length) {
    console.log(`❌ No pharmacy found stocking "${drugName}"`);
    return;
  }

  console.log(`\n🏥 Pharmacies stocking "${drugName}" (${entries.length} found):`);
  entries.forEach(e => {
    const p = e.pharmacyId;
    const status = p?.isOpen ? '🟢 Open' : '🔴 Closed';
    console.log(`   ${status} ${p?.name || 'Unknown'}`);
    console.log(`      📍 ${p?.address}, ${p?.city} (${p?.region})`);
    console.log(`      📞 ${p?.phone}`);
    console.log(`      📦 Stock: ${e.quantity} units | In Stock: ${e.inStock}`);
  });
}

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connected to MongoDB Atlas');

  // Test these drugs
  const testDrugs = ['Paracetamol', 'Para', 'Amox', 'Flagyl', 'Quinine'];

  for (const drug of testDrugs) {
    await testSearch(drug);
  }

  console.log('\n\n📋 DATABASE SUMMARY');
  console.log('─'.repeat(50));
  const pharmacyCount = await PharmacySource.countDocuments();
  const drugCount = await DrugIndex.countDocuments();
  const inStockCount = await DrugIndex.countDocuments({ inStock: true });
  console.log(`   🏥 Pharmacies: ${pharmacyCount}`);
  console.log(`   💊 Drug entries total: ${drugCount}`);
  console.log(`   ✅ In-stock entries: ${inStockCount}`);

  const allDrugs = await DrugIndex.distinct('drugName');
  console.log(`\n   📦 All available drugs (${allDrugs.length}):`);
  allDrugs.sort().forEach(d => console.log(`      • ${d}`));

  process.exit(0);
}

main().catch(err => { console.error(err); process.exit(1); });
