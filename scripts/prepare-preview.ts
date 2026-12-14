import { openDatabase } from "../src/lib/db/client";
import { migrate } from "../src/lib/db/schema";

// Only the disposable Preview database is initialized during a deployment.
// A production cutover always requires a separately verified migration.
async function preparePreview() {
  const { VERCEL, VERCEL_ENV, INTERACTION_DB, TURSO_DATABASE_URL, TURSO_AUTH_TOKEN, VISIT_HMAC_KEY } = process.env;
  if (VERCEL !== "1" || VERCEL_ENV !== "preview") return;
  if (INTERACTION_DB !== "turso" || !TURSO_DATABASE_URL || !TURSO_AUTH_TOKEN || !VISIT_HMAC_KEY) {
    console.warn("Preview interactions disabled: missing preview database settings.");
    return;
  }
  const db = openDatabase();
  try {
    await migrate(db);
    console.log("Preview schema verified.");
  } finally {
    db.close();
  }
}

preparePreview().catch((error) => {
  console.error("Preview schema initialization failed.", error?.code ?? "Check Preview configuration");
  process.exitCode = 1;
});
