import { createHmac, randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@libsql/client";
import { hashSessionId, openDatabase } from "../src/lib/db/client";
import { migrate } from "../src/lib/db/schema";
import { importHistory, verifyHistory } from "./blob-migration-import";
import { backup, blobReader, inventory, MigrationError, readBackup } from "./blob-migration-source";

const usage = `pnpm blob:migrate inventory
pnpm blob:migrate backup <new-file>
pnpm blob:migrate dry-run <file>
pnpm blob:migrate import <file> --target <database-host-or-absolute-path>
pnpm blob:migrate verify <file> --target <database-host-or-absolute-path>`;

function requireTarget(target: string) {
  const { INTERACTION_DB, LOCAL_DB_PATH, TURSO_DATABASE_URL } = process.env;
  if (INTERACTION_DB === "local" && LOCAL_DB_PATH && realpathSync(resolve(LOCAL_DB_PATH)) === target) return;
  if (INTERACTION_DB === "turso" && TURSO_DATABASE_URL) {
    const url = new URL(TURSO_DATABASE_URL);
    if (["https:", "libsql:"].includes(url.protocol) && url.host === target && !url.username && !url.password &&
        (!url.pathname || url.pathname === "/") && !url.search && !url.hash) return;
  }
  throw new MigrationError("Explicit database configuration and --target must match.");
}

async function main(args: string[]) {
  const [action, path, flag, target] = args;
  const secret = process.env.BLOB_BACKUP_SECRET ?? "";
  if (action === "inventory" && args.length === 1) {
    return (await inventory(blobReader(process.env.BLOB_READ_WRITE_TOKEN ?? ""))).summary;
  }
  if (!path) throw new MigrationError(usage);
  if (action === "backup" && args.length === 2) {
    return backup(blobReader(process.env.BLOB_READ_WRITE_TOKEN ?? ""), path, secret);
  }
  if (action === "dry-run" && args.length === 2) {
    const data = await readBackup(path, secret);
    const key = randomBytes(32);
    const db = createClient({ url: "file::memory:?cache=shared" });
    try {
      await migrate(db);
      const result = await importHistory(db, data, (id) => createHmac("sha256", key).update(id).digest("hex"));
      return { dryRun: true, ...result };
    } finally {
      db.close();
    }
  }
  if ((action !== "import" && action !== "verify") || args.length !== 4 || flag !== "--target" || !target) {
    throw new MigrationError(usage);
  }
  requireTarget(target);
  const data = await readBackup(path, secret);
  const db = openDatabase();
  try {
    const operation = action === "import" ? importHistory : verifyHistory;
    return { action, ...await operation(db, data, hashSessionId) };
  } finally {
    db.close();
  }
}

main(process.argv.slice(2))
  .then((summary) => console.log(JSON.stringify(summary, null, 2)))
  .catch((error: unknown) => {
    // SDK and SQL messages can contain object names, session IDs and connection details.
    const code = error instanceof Error && "code" in error ? String(error.code) : "";
    const safeCode = /^(?:SQLITE_[A-Z_]+|EEXIST|ENOENT|EACCES)$/.test(code) ? ` (${code})` : "";
    console.error(error instanceof MigrationError ? error.message : `Migration failed${safeCode}. See docs/blob-migration.md.`);
    process.exitCode = 1;
  });
