const cron = require('node-cron');
const SearchTransaction = require('../models/SearchTransaction');
const RegionalDemand = require('../models/RegionalDemand');

/**
 * Aggregate demand data from SearchTransactions into RegionalDemand.
 * Can be called manually (from admin route) or via cron.
 */
async function runAggregation({ since } = {}) {
  console.log('[AggregateJob] Starting demand aggregation...');

  // Default: last 25 hours (slight overlap to avoid gaps).
  // Pass since=null to aggregate ALL historical data (e.g. after seed).
  const sinceFilter = since === undefined
    ? new Date(Date.now() - 25 * 60 * 60 * 1000)
    : since;

  const query = sinceFilter ? { createdAt: { $gte: sinceFilter } } : {};
  const transactions = await SearchTransaction.find(query);
  console.log(`[AggregateJob] Processing ${transactions.length} transactions`);

  for (const tx of transactions) {
    const period = tx.createdAt.toISOString().slice(0, 7); // "YYYY-MM"
    const { fromRegion: region, fromCity: city, drugsSearched, searchScope, resultSummary } = tx;

    if (!region || !city || !drugsSearched?.length) continue;

    for (const drugName of drugsSearched) {
      const notFound = resultSummary?.drugsNotFoundAnywhere?.includes(drugName) ? 1 : 0;
      const foundLocally = resultSummary?.allDrugsFoundLocally ? 1 : 0;
      const extended = searchScope === 'extended' ? 1 : 0;

      await RegionalDemand.findOneAndUpdate(
        { region, city, drugName, period },
        {
          $inc: {
            searchCount: 1,
            foundLocallyCount: foundLocally,
            notFoundCount: notFound,
            extendedSearchCount: extended
          },
          $set: { lastUpdated: new Date() }
        },
        { upsert: true, new: true }
      );
    }
  }

  console.log('[AggregateJob] Demand aggregation complete ✓');
}

/**
 * Schedule nightly aggregation at midnight.
 * Called once from server.js on startup.
 */
function scheduleAggregation() {
  cron.schedule('0 0 * * *', async () => {
    try {
      await runAggregation();
    } catch (err) {
      console.error('[AggregateJob] Error during scheduled run:', err);
    }
  });
  console.log('[AggregateJob] Scheduled nightly at 00:00');
}

module.exports = { runAggregation, scheduleAggregation };
