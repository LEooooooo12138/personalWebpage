import { openDatabase } from "../src/lib/db/client";
import { migrate } from "../src/lib/db/schema";

async function main() {
  if (process.env.INTERACTION_DB === "turso") {
    const host = new URL(process.env.TURSO_DATABASE_URL || "").hostname;
    if (!host || process.argv[2] !== "--target" || process.argv[3] !== host) {
      throw new Error("For remote migrations specify --target <database-host>");
    }
  }
  const db = openDatabase();
  try {
    await migrate(db);
    console.log("Interaction database initialized.");
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error("Database initialization failed.", error instanceof Error ? error.message : "Unknown error");
  process.exitCode = 1;
});
