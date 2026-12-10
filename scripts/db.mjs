// Database tasks. Usage: node scripts/db.mjs <command>
//
//   status    Check the connection, Postgres version, extension, migrations and row counts
//   migrate   Apply db/migrations/*.sql that have not run yet
//   seed      Load labs, benches and programs from data/inventory.json (safe to re-run).
//             Programs are only added, never overwritten: after the first seed,
//             manage names, priority and active flags on Admin > Programs.
//             --sample  also add sample equipment, operational statuses, bookings
//                       and conflict requests around today, and a sample
//                       strategic plan (each only where nothing exists yet)
//   setup     migrate, then seed (passes --sample through)
//   reset     Drop everything in the public schema. Requires --yes
//
// Reads DATABASE_URL from the environment, .env.local or .env.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { buildInventory, isoDateFromToday, SAMPLE_ADMIN, stableId } from "../data/build-inventory.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(root, file));
  } catch {
    // The file is optional.
  }
}

const [command, ...flags] = process.argv.slice(2);
const has = (flag) => flags.includes(flag);

function describeTarget(url) {
  try {
    const u = new URL(url);
    return `${u.hostname}${u.port ? `:${u.port}` : ""}${u.pathname}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

async function connect() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
  } catch (err) {
    console.error(`Could not connect to ${describeTarget(url)}: ${err.message}`);
    process.exit(1);
  }
  return client;
}

async function migrationFiles() {
  return (await readdir(path.join(root, "db", "migrations"))).filter((f) => f.endsWith(".sql")).sort();
}

async function migrate(client) {
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const applied = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  let count = 0;
  for (const file of await migrationFiles()) {
    if (applied.has(file)) continue;
    const sql = await readFile(path.join(root, "db", "migrations", file), "utf8");
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      console.error(`Migration ${file} failed: ${err.message}`);
      if (/btree_gist/.test(err.message)) {
        console.error(
          "The btree_gist extension is required for the no-double-booking constraint.\n" +
            "Ask a database admin to run: CREATE EXTENSION btree_gist;",
        );
      }
      process.exit(1);
    }
    console.log(`applied  ${file}`);
    count += 1;
  }
  console.log(count ? `${count} migration(s) applied.` : "Schema is up to date.");
}

async function seed(client, { sample }) {
  const raw = JSON.parse(await readFile(path.join(root, "data", "inventory.json"), "utf8"));
  const { labs, programs, resources, sampleStatuses } = buildInventory(raw, { includeSamples: sample });

  await client.query("BEGIN");
  for (const lab of labs) {
    await client.query(
      `INSERT INTO lab (id, code, name, timezone, slot_minutes, settings, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, name = EXCLUDED.name,
         timezone = EXCLUDED.timezone, slot_minutes = EXCLUDED.slot_minutes,
         settings = EXCLUDED.settings, sort_order = EXCLUDED.sort_order`,
      [lab.id, lab.code, lab.name, lab.timezone, lab.slotMinutes, JSON.stringify(lab.settings), lab.sortOrder],
    );
  }
  // Insert-only: admins own program names, priority and active flags once
  // they exist. A program new to the file goes to the lowest priority.
  let programsAdded = 0;
  for (const p of programs) {
    const res = await client.query(
      `INSERT INTO program (id, code, name, priority, sort_order)
       SELECT $1::uuid, $2::text, $3::text, COALESCE(max(priority), 0) + 1, COALESCE(max(priority), 0) + 1 FROM program
       ON CONFLICT DO NOTHING`,
      [p.id, p.code, p.name],
    );
    programsAdded += res.rowCount ?? 0;
  }
  // Operational status is not touched here: admins set it in the app.
  for (const r of resources) {
    await client.query(
      `INSERT INTO resource (id, lab_id, kind, code, name, description, status, specs, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, name = EXCLUDED.name,
         description = EXCLUDED.description, status = EXCLUDED.status,
         specs = EXCLUDED.specs, sort_order = EXCLUDED.sort_order`,
      [r.id, r.labId, r.kind, r.code, r.name, r.description, r.status, JSON.stringify(r.specs), r.sortOrder],
    );
  }
  await client.query("COMMIT");
  const benches = resources.filter((r) => r.kind === "bench").length;
  console.log(
    `Seeded ${labs.length} labs, ${benches} benches, ${resources.length - benches} equipment items; ${programsAdded} of ${programs.length} programs were new.`,
  );

  if (sample) {
    await seedSampleStatuses(client, sampleStatuses);
    await seedSampleBookings(client, { labs, programs, resources });
    await seedSamplePlan(client, { labs, programs, resources });
  }
}

async function seedSampleStatuses(client, statuses) {
  let applied = 0;
  for (const s of statuses) {
    // Only benches nobody has set a status on yet.
    const res = await client.query(
      `UPDATE resource SET operational_status = $2, operational_note = $3,
         operational_updated_at = now(), operational_updated_by = $4
       WHERE id = $1 AND operational_updated_at IS NULL`,
      [s.resourceId, s.status, s.note, SAMPLE_ADMIN],
    );
    applied += res.rowCount ?? 0;
  }
  console.log(`Set ${applied} sample operational statuses.`);
}

async function seedSampleBookings(client, { labs, programs, resources }) {
  const existing = (await client.query("SELECT count(*)::int AS n FROM booking")).rows[0].n;
  if (existing > 0) {
    console.log(`Skipped sample bookings: the booking table already has ${existing} row(s).`);
    return;
  }
  const samples = JSON.parse(await readFile(path.join(root, "data", "sample-bookings.json"), "utf8"));
  let added = 0;
  for (const s of samples) {
    const lab = labs.find((l) => l.code === s.lab);
    const program = programs.find((p) => p.code === s.program);
    const held = [s.bench, ...(s.equipment ?? [])].map((name) =>
      resources.find((r) => r.labId === lab?.id && r.name === name),
    );
    if (!lab || !program || held.some((r) => !r)) continue;
    const pending = s.state === "pending";
    const id = stableId(`sample:${s.lab}:${s.bench}:${s.dayOffset}:${s.start}${pending ? ":pending" : ""}`);
    try {
      await client.query("BEGIN");
      // Start = today in the lab's timezone, shifted by dayOffset, at the given local time.
      await client.query(
        `WITH t AS (
           SELECT ((date_trunc('day', now() AT TIME ZONE $6::text) + make_interval(days => $7::int) + $8::time)
                   AT TIME ZONE $6::text) AS s
         )
         INSERT INTO booking (id, lab_id, requester_name, requester_email, program_id, period, purpose, state)
         SELECT $1, $2, $3, $4, $5, tstzrange(t.s, t.s + make_interval(mins => $9::int), '[)'), $10, $11 FROM t`,
        [
          id,
          lab.id,
          s.name,
          s.email,
          program.id,
          lab.timezone,
          s.dayOffset,
          s.start,
          s.durationMinutes,
          s.purpose,
          pending ? "pending" : "confirmed",
        ],
      );
      // A pending request's allocations are outside the no-overlap constraint
      // until an admin approves it.
      await client.query(
        `INSERT INTO allocation (resource_id, lab_id, booking_id, period, state)
         SELECT r, b.lab_id, b.id, b.period, $3 FROM booking b, unnest($2::uuid[]) AS r WHERE b.id = $1`,
        [id, held.map((r) => r.id), pending ? "pending" : "active"],
      );
      await client.query("COMMIT");
      added += 1;
    } catch (err) {
      await client.query("ROLLBACK");
      console.warn(`Skipped a sample booking (${s.lab} ${s.bench}): ${err.message}`);
    }
  }
  console.log(`Added ${added} sample bookings and conflict requests around today.`);
}

async function seedSamplePlan(client, { labs, programs, resources }) {
  const existing = (await client.query("SELECT count(*)::int AS n FROM plan_entry")).rows[0].n;
  if (existing > 0) {
    console.log(`Skipped the sample plan: plan_entry already has ${existing} row(s).`);
    return;
  }
  const samples = JSON.parse(await readFile(path.join(root, "data", "sample-plan.json"), "utf8"));
  let added = 0;
  for (const s of samples) {
    const lab = labs.find((l) => l.code === s.lab);
    const program = programs.find((p) => p.code === s.program);
    const bench = resources.find((r) => r.labId === lab?.id && r.kind === "bench" && r.name === s.bench);
    if (!lab || !program || !bench) continue;
    await client.query(
      `INSERT INTO plan_entry (id, lab_id, resource_id, program_id, effort, start_date, end_date, status, notes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6::date, $7::date, $8, $9, $10, $10)`,
      [
        stableId(`sample-plan:${s.lab}:${s.bench}:${s.effort}`),
        lab.id,
        bench.id,
        program.id,
        s.effort,
        isoDateFromToday(s.startDay),
        isoDateFromToday(s.endDay),
        s.status,
        s.notes,
        SAMPLE_ADMIN,
      ],
    );
    added += 1;
  }
  console.log(`Added ${added} sample strategic plan entries.`);
}

async function status(client) {
  const version = (await client.query("SHOW server_version")).rows[0].server_version;
  console.log(`Connected to ${describeTarget(process.env.DATABASE_URL)} (PostgreSQL ${version})`);

  const ext = await client.query(
    `SELECT (SELECT extversion FROM pg_extension WHERE extname = 'btree_gist') AS installed,
            (SELECT default_version FROM pg_available_extensions WHERE name = 'btree_gist') AS available`,
  );
  const { installed, available } = ext.rows[0];
  console.log(
    `btree_gist: ${installed ? `installed (${installed})` : available ? "available, not installed yet (migrate installs it)" : "NOT AVAILABLE on this server"}`,
  );

  const hasMigrations = (await client.query("SELECT to_regclass('public.schema_migrations') AS t")).rows[0].t;
  if (!hasMigrations) {
    console.log("Schema: not created yet. Run: npm run db:setup");
    return;
  }
  const applied = (await client.query("SELECT name FROM schema_migrations ORDER BY name")).rows.map((r) => r.name);
  console.log(`Migrations applied: ${applied.join(", ") || "none"}`);
  const waiting = (await migrationFiles()).filter((f) => !applied.includes(f));
  if (waiting.length) console.log(`Migrations NOT applied yet: ${waiting.join(", ")}. Run: npm run db:migrate`);
  for (const table of ["lab", "program", "resource", "booking", "allocation", "booking_request", "audit_event", "plan_entry"]) {
    const exists = (await client.query("SELECT to_regclass($1) AS t", [`public.${table}`])).rows[0].t;
    if (!exists) continue;
    const n = (await client.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n;
    console.log(`  ${table.padEnd(16)} ${n}`);
  }
  if (!waiting.length) {
    const pending = (await client.query("SELECT count(*)::int AS n FROM booking WHERE state = 'pending'")).rows[0].n;
    console.log(`  conflict requests waiting for a decision: ${pending}`);
  }
}

async function reset(client) {
  if (!has("--yes")) {
    console.error(
      `This deletes every table and all data in the public schema of ${describeTarget(process.env.DATABASE_URL)}.\n` +
        "Re-run with --yes to confirm: npm run db:reset -- --yes",
    );
    process.exit(1);
  }
  await client.query("DROP SCHEMA public CASCADE");
  await client.query("CREATE SCHEMA public");
  console.log("Public schema dropped and recreated. Run: npm run db:setup");
}

const commands = {
  status,
  migrate,
  seed: (client) => seed(client, { sample: has("--sample") }),
  setup: async (client) => {
    await migrate(client);
    await seed(client, { sample: has("--sample") });
  },
  reset,
};

if (!commands[command]) {
  console.error("Usage: node scripts/db.mjs <status|migrate|seed|setup|reset> [--sample] [--yes]");
  process.exit(1);
}

const client = await connect();
try {
  await commands[command](client);
} finally {
  await client.end();
}
