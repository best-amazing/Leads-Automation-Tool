const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { enrichOneListing } = require('../dist/src/lib/deed-data/enrich-listings');

(async () => {
  const testAddresses = [
    '6210 Witherby Ave, Cincinnati, OH 45224',
    '820 Oak St, Hamilton, IL 62341',
    '2041 Lark Ave, Sheffield, IA 50475'
  ];

  for (const addr of testAddresses) {
    console.log(`\nTesting: ${addr}`);
    const res = await enrichOneListing({ address: addr });
    console.log('Result:', {
      latestDeedTransferDate: res.latestDeedTransferDate,
      deedDataSource: res.deedDataSource,
      enrichmentNote: res.enrichmentNote
    });
  }
})();

