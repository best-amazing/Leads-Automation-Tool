import "dotenv/config";
import * as fs from "fs";
import { RealtorAddressEnricher } from "C:/Users/USER/Work/AB-group/Leads-Automation-Tool/real-estate-scraper/server/src/scrapers/realtor/realtor.address.enricher";
(async () => {
  const [inFile, outFile] = process.argv.slice(2);
  const addrs = fs.readFileSync(inFile, "utf8").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const e = new RealtorAddressEnricher();
  const out: any[] = [];
  for (const a of addrs) {
    try {
      const r = await e.lookup(a);
      out.push({ input: a, found: r.found || r.propertyId != null, address: r.address, beds: r.bedrooms, baths: r.bathrooms, sqft: r.squareFeet, lotSqft: r.lotSqft, yearBuilt: r.yearBuilt, type: r.propertyType, status: r.status, url: r.url });
    } catch (err: any) { out.push({ input: a, error: err.message }); }
    fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  }
  console.log("DONE", out.length);
})();
