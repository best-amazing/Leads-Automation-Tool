import { prisma } from "../src/db/client";

async function main() {
  const keys = ["d:409 genoa ave nw|44646", "rl:M32215-17664", "d:425 broadway st|62640"];
  const rows = await prisma.aduDedupeKey.findMany({ where: { dedupKey: { in: keys } } });
  console.log(rows);
  await prisma.$disconnect();
}

main();
