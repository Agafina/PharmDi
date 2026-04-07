// ================================================================
// PHARMDI CONNECTOR LAYER — PLUGIN ARCHITECTURE
// ================================================================
// Each pharmacy is registered as a PharmacySource document.
// The connector reads their DB via the appropriate adapter,
// normalizes inventory, and writes it into the DrugIndex.
//
// To add support for a new DB type:
//   1. Create /connector/adapters/{type}Adapter.js
//   2. Implement: async fetchInventory(pharmacySource) => [{
//        drugName, genericName, aliases, quantity, inStock
//      }]
//   3. Register it in the ADAPTERS map below.
//
// The syncPharmacy() function is called:
//   - On server startup (for all mock sources)
//   - By the nightly cron job (for all live sources)
//   - Manually via admin API (future)
// ================================================================

const PharmacySource = require('../models/PharmacySource');
const DrugIndex = require('../models/DrugIndex');

const ADAPTERS = {
  mock: require('./adapters/mockAdapter'),
  mongo: require('./adapters/mongoAdapter'),
  mysql: require('./adapters/mysqlAdapter'),
  postgres: require('./adapters/postgresAdapter'),
  excel: require('./adapters/excelAdapter'),
  api: require('./adapters/apiAdapter'),
};

async function syncPharmacy(pharmacySource) {
  const adapter = ADAPTERS[pharmacySource.sourceType];
  if (!adapter) throw new Error(`No adapter: ${pharmacySource.sourceType}`);
  try {
    const inventory = await adapter.fetchInventory(pharmacySource);
    await writeToDrugIndex(pharmacySource._id, inventory);
    await PharmacySource.findByIdAndUpdate(pharmacySource._id, {
      lastSyncedAt: new Date(),
      syncStatus: 'ok',
      syncError: null
    });
  } catch (err) {
    await PharmacySource.findByIdAndUpdate(pharmacySource._id, {
      syncStatus: 'error',
      syncError: err.message
    });
    console.error(`[Connector] Sync failed for ${pharmacySource.name}: ${err.message}`);
  }
}

async function writeToDrugIndex(pharmacyId, inventory) {
  for (const item of inventory) {
    await DrugIndex.findOneAndUpdate(
      { pharmacyId, drugName: item.drugName },
      { ...item, pharmacyId, lastUpdated: new Date() },
      { upsert: true, new: true }
    );
  }
}

module.exports = { syncPharmacy };
