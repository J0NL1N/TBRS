// End-to-end checks against a running app, through the public API.
// Works the same on mock data and on Postgres, so it is the quickest way to
// prove a newly plugged-in database behaves.
//
//   npm run dev          (in one terminal)
//   npm run smoke        (in another)   or: BASE_URL=http://host:port npm run smoke
//
// It books and then cancels its own test bookings, two to four weeks ahead,
// under the sample people's names with +smoke @example.com addresses, and
// "Smoke test" in every purpose and decision reason. From rollout stage 6 it also submits, decides
// and withdraws conflict requests, and briefly changes one bench's
// operational status, then puts it back. ADMIN_KEY is read from the
// environment, .env.local or .env.
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(path.join(root, file));
  } catch {
    // The file is optional.
  }
}

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ADMIN_KEY = process.env.ADMIN_KEY?.trim() ?? "";
// The same four people as the sample data; the admin is the sample admin.
const PEOPLE = ["Mike Johnson", "Maneh Begi", "Jon Lin", "Jinesh Patel"];
const ADMIN = { "x-admin-name": "Jinesh Patel", ...(ADMIN_KEY ? { "x-admin-key": ADMIN_KEY } : {}) };
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const run = Math.random().toString(36).slice(2, 8);
const created = [];
let passed = 0;
let failed = 0;
let restoreStatus = null;

function check(name, ok, detail = "") {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${!ok && detail ? `  (${detail})` : ""}`);
}

async function api(method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // Non-JSON response; the status is still checked.
  }
  return { status: res.status, json };
}

// Each tag is one requester: a sample person's name, with an address of its
// own so the per-email limit checks start from zero.
const people = new Map();
const person = (tag) => {
  if (!people.has(tag)) people.set(tag, PEOPLE[people.size % PEOPLE.length]);
  return people.get(tag);
};
const email = (tag) => `${person(tag).toLowerCase().replace(" ", ".")}+smoke-${run}-${tag}@example.com`;

async function book(bench, start, hours, tag, extra = {}) {
  const res = await api("POST", "/api/v1/booking-requests", {
    benchId: bench.id,
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + hours * HOUR).toISOString(),
    requesterName: person(tag),
    requesterEmail: email(tag),
    programCode: "OTHER",
    purpose: `Automated smoke test ${run}: checks booking rules end to end.`,
    ...extra,
  });
  if (res.status === 201 || res.status === 202) created.push({ id: res.json.booking.id, email: email(tag) });
  return res;
}

const decide = (id, body) => api("POST", `/api/v1/admin/conflicts/${id}/decision`, body, ADMIN);

try {
  const health = await api("GET", "/api/health");
  check("health endpoint responds", health.status === 200, `status ${health.status}`);
  if (health.status !== 200) throw new Error(`App not reachable at ${BASE}. Is "npm run dev" running?`);
  const stage = health.json.rolloutStage;
  console.log(`       data source: ${health.json.dataSource}, rollout stage: ${stage}`);
  if (stage < 5) throw new Error("Set ROLLOUT_STAGE=5 or higher to run the smoke test.");

  const labs = (await api("GET", "/api/v1/labs")).json.labs;
  const benches = (await api("GET", "/api/v1/benches")).json.benches;
  check("labs and benches are listed", labs.length > 0 && benches.length > 0, `${labs.length} labs, ${benches.length} benches`);
  check("every bench has an operational status", benches.every((b) => ["fmc", "pmc", "nmc"].includes(b.operationalStatus)));
  const lab = labs[labs.length - 1];
  const labBenches = benches.filter((b) => b.labId === lab.id);
  const [benchA, benchB] = labBenches.slice(-2);
  console.log(`       using ${benchA.name} and ${benchB.name} in ${lab.name}`);

  // A whole-hour UTC start 14 to 20 days out, so repeated runs rarely collide
  // and every booking below stays inside the default 30-day advance window.
  const day = 14 + Math.floor(Math.random() * 7);
  const base = Math.floor(Date.now() / DAY) * DAY + day * DAY + 15 * HOUR;

  // 1. Many people ask for the same slot at the same instant: exactly one wins.
  const race = await Promise.all(Array.from({ length: 8 }, (_, i) => book(benchA, base, 2, `race${i}`)));
  const winners = race.filter((r) => r.status === 201).length;
  const denied = race.filter((r) => r.status === 409 && r.json?.code === "no_capacity").length;
  check("8 simultaneous requests for one slot: exactly 1 booked", winners === 1, `${winners} booked`);
  check("the other 7 are denied as no_capacity", denied === 7, `${denied} denied`);
  check("a denial lists alternatives", race.some((r) => r.status === 409 && r.json.alternatives?.length > 0));

  // 2. Back-to-back is allowed; any overlap is not.
  const after = await book(benchA, base + 2 * HOUR, 1, "after");
  check("back-to-back booking (starts when the other ends) is accepted", after.status === 201, `status ${after.status}`);
  const overlap = await book(benchA, base + 1 * HOUR, 2, "overlap");
  check("partially overlapping booking is denied", overlap.status === 409, `status ${overlap.status}`);

  // 3. A booking that crosses midnight in the lab.
  const overnight = await book(benchB, base + 12 * HOUR, 10, "overnight");
  check("booking across midnight is accepted", overnight.status === 201, `status ${overnight.status}`);

  // 4. Malformed requests.
  const backwards = await book(benchB, base, -1, "backwards");
  check("end before start is rejected (422)", backwards.status === 422, `status ${backwards.status}`);
  const offGrid = await book(benchB, base + 7 * 60_000, 1, "offgrid");
  check("start off the slot grid is rejected (422)", offGrid.status === 422, `status ${offGrid.status}`);
  const past = await book(benchB, Date.now() - 48 * HOUR - (Date.now() % HOUR), 1, "past");
  check("start in the past is rejected (422)", past.status === 422, `status ${past.status}`);
  const noEmail = await book(benchB, base, 1, "bademail", { requesterEmail: "not-an-email" });
  check("invalid email is rejected (422)", noEmail.status === 422 && !!noEmail.json.fieldErrors?.requesterEmail);
  const shortPurpose = await book(benchB, base, 1, "short", { purpose: "Testing" });
  check("a purpose without detail is rejected (422)", shortPurpose.status === 422 && !!shortPurpose.json.fieldErrors?.purpose);

  // 5. Booking limits.
  const maxHours = lab.settings.maxDurationMinutes / 60;
  const tooLong = await book(benchB, base + 48 * HOUR, maxHours + 1, "toolong");
  check(`longer than the ${maxHours} h maximum is denied as policy_limit`, tooLong.status === 409 && tooLong.json.code === "policy_limit");
  const tooFar = await book(benchB, base + (lab.settings.maxAdvanceDays + 5) * DAY, 1, "toofar");
  check(`more than ${lab.settings.maxAdvanceDays} days ahead is denied as policy_limit`, tooFar.status === 409 && tooFar.json.code === "policy_limit");
  const cap = lab.settings.maxActiveBookingsPerEmail;
  const many = [];
  for (let i = 0; i <= cap; i += 1) many.push(await book(benchB, base + (72 + i * 2) * HOUR, 1, "cap"));
  check(
    `the same email can hold ${cap} upcoming bookings, and the next is denied`,
    many.slice(0, cap).every((r) => r.status === 201) && many[cap].status === 409 && many[cap].json.code === "policy_limit",
    many.map((r) => r.status).join(","),
  );

  // 6. Look up and cancel.
  const mine = await api("POST", "/api/v1/bookings/search", { email: email("cap") });
  check("look up by email returns that person's bookings", mine.status === 200 && mine.json.bookings.length === cap);
  const winner = created[0];
  const wrongOwner = await api("POST", `/api/v1/bookings/${winner.id}/cancel`, { email: email("someone-else") });
  check("cancelling with a different email is refused (403)", wrongOwner.status === 403, `status ${wrongOwner.status}`);
  const cancel = await api("POST", `/api/v1/bookings/${winner.id}/cancel`, { email: winner.email });
  check("the owner can cancel", cancel.status === 200 && cancel.json.booking.state === "cancelled");
  const again = await api("POST", `/api/v1/bookings/${winner.id}/cancel`, { email: winner.email });
  check("cancelling twice is refused (409)", again.status === 409, `status ${again.status}`);
  const rebook = await book(benchA, base, 2, "rebook");
  check("the freed slot can be booked again", rebook.status === 201, `status ${rebook.status}`);

  // 7. The calendar and the scheduling assistant reflect it.
  const from = new Date(base - HOUR).toISOString();
  const to = new Date(base + 4 * HOUR).toISOString();
  const cal = await api("GET", `/api/v1/calendar?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&lab=${lab.code}`);
  const onA = cal.json.entries.filter((e) => e.resourceId === benchA.id);
  check("calendar shows the two live bookings on the bench, not the cancelled one", onA.length === 2, `${onA.length} entries`);
  check("calendar entries do not expose emails", cal.json.entries.every((e) => !("requesterEmail" in e)));
  const schedule = await api("GET", `/api/v1/labs/${encodeURIComponent(lab.code)}/schedule?date=${new Date(base).toISOString().slice(0, 10)}`);
  check(
    "the scheduling assistant gets the lab's benches and bookings, without emails",
    schedule.status === 200 &&
      labBenches.every((b) => schedule.json.resources.some((r) => r.id === b.id)) &&
      schedule.json.entries.filter((e) => e.resourceId === benchA.id && e.state === "active").length >= 2 &&
      schedule.json.entries.every((e) => !("requesterEmail" in e)),
    `status ${schedule.status}`,
  );

  // 8. Conflict requests and adjudication (stage 6).
  if (stage >= 6) {
    const t = base + 5 * DAY;
    const holder = await book(benchA, t, 2, "holder");
    check("a booking to contest is made", holder.status === 201, `status ${holder.status}`);
    const plain = await book(benchA, t + HOUR, 2, "req1");
    check(
      "a conflicting request is denied by default, with the option to submit it",
      plain.status === 409 && plain.json.canSubmitForAdjudication === true,
      `status ${plain.status}`,
    );
    const req1 = await book(benchA, t + HOUR, 2, "req1", { onConflict: "submit" });
    check("submitting it for adjudication returns 202 and a pending request", req1.status === 202 && req1.json.booking.state === "pending", `status ${req1.status}`);
    const id1 = req1.json?.booking?.id;

    if (ADMIN_KEY) {
      const noKey = await api("GET", "/api/v1/admin/conflicts");
      check("the admin API refuses requests without the key (401)", noKey.status === 401, `status ${noKey.status}`);
    }
    const queue = await api("GET", "/api/v1/admin/conflicts", undefined, ADMIN);
    const item = queue.json?.requests?.find((r) => r.booking.id === id1);
    check(
      "the admin queue lists the request and the booking it conflicts with",
      !!item && item.conflicts.some((c) => c.bookingId === holder.json.booking.id),
      `status ${queue.status}`,
    );
    const noNote = await decide(id1, { decision: "approve", note: "" });
    check("a decision needs a reason (422)", noNote.status === 422, `status ${noNote.status}`);
    const declined = await decide(id1, { decision: "decline", note: "Smoke test: the existing booking keeps the bench" });
    check("decline: the request is declined", declined.status === 200 && declined.json.booking.state === "declined", `status ${declined.status}`);
    const twice = await decide(id1, { decision: "approve", note: "Smoke test: again" });
    check("deciding twice is refused (409)", twice.status === 409, `status ${twice.status}`);

    const req2 = await book(benchA, t + HOUR, 2, "req2", { onConflict: "submit" });
    const approved = await decide(req2.json?.booking?.id, { decision: "approve", note: "Smoke test: higher priority" });
    check(
      "approve: the request is confirmed and replaces the booking it conflicts with",
      approved.status === 200 &&
        approved.json.booking.state === "confirmed" &&
        approved.json.displaced.some((d) => d.id === holder.json.booking.id),
      `status ${approved.status}`,
    );
    const replaced = await api("GET", `/api/v1/bookings/${holder.json.booking.id}`);
    check(
      "the replaced booking shows as displaced, with the reason",
      replaced.json?.booking?.state === "displaced" && replaced.json.booking.decisionNote === "Smoke test: higher priority",
    );
    const holderCancel = await api("POST", `/api/v1/bookings/${holder.json.booking.id}/cancel`, { email: email("holder") });
    check("a displaced booking cannot be cancelled (409)", holderCancel.status === 409, `status ${holderCancel.status}`);

    const req3 = await book(benchA, t + HOUR, 1, "req3", { onConflict: "submit" });
    const reassigned = await decide(req3.json?.booking?.id, {
      decision: "reassign",
      benchId: benchB.id,
      note: "Smoke test: use the other bench",
    });
    check(
      "reassign: the request is confirmed on a free bench and replaces no one",
      reassigned.status === 200 && reassigned.json.booking.benchId === benchB.id && reassigned.json.displaced.length === 0,
      `status ${reassigned.status}`,
    );

    const req4 = await book(benchA, t + HOUR, 1, "req4", { onConflict: "submit" });
    const withdrawn = await api("POST", `/api/v1/bookings/${req4.json?.booking?.id}/cancel`, { email: email("req4") });
    check("the requester can withdraw a pending request", withdrawn.status === 200 && withdrawn.json.withdrawn === true, `status ${withdrawn.status}`);

    // Operational status, put back afterwards.
    const original = benches.find((b) => b.id === benchB.id);
    restoreStatus = { id: benchB.id, operationalStatus: original.operationalStatus, note: original.operationalNote ?? "" };
    const noReason = await api("PATCH", `/api/v1/admin/benches/${benchB.id}`, { operationalStatus: "nmc" }, ADMIN);
    check("marking a bench Not Mission Capable needs a reason (422)", noReason.status === 422, `status ${noReason.status}`);
    const nmc = await api("PATCH", `/api/v1/admin/benches/${benchB.id}`, { operationalStatus: "nmc", note: "Smoke test: bench check" }, ADMIN);
    check("an admin can change a bench's operational status", nmc.status === 200 && nmc.json.bench.operationalStatus === "nmc", `status ${nmc.status}`);
    const listed = (await api("GET", `/api/v1/benches?lab=${encodeURIComponent(lab.code)}`)).json.benches.find((b) => b.id === benchB.id);
    check("everyone sees the new status", listed?.operationalStatus === "nmc" && listed.operationalNote === "Smoke test: bench check");
  }

  // 9. Strategic plan (stage 7).
  if (stage >= 7) {
    const today = new Date().toISOString().slice(0, 10);
    const later = new Date(Date.now() + 180 * DAY).toISOString().slice(0, 10);
    const plan = await api("GET", `/api/v1/plan?from=${today}&to=${later}`);
    check("the strategic plan API lists entries", plan.status === 200 && Array.isArray(plan.json.entries), `status ${plan.status}`);
    const backwardsPlan = await api("GET", "/api/v1/plan?from=2027-02-01&to=2027-01-01");
    check("the plan API rejects a backwards range (422)", backwardsPlan.status === 422, `status ${backwardsPlan.status}`);
  }
} catch (err) {
  failed += 1;
  console.error(`\n${err.message}`);
} finally {
  // Clean up: cancel or withdraw everything this run created.
  let cleaned = 0;
  for (const b of created) {
    const res = await api("POST", `/api/v1/bookings/${b.id}/cancel`, { email: b.email }).catch(() => null);
    if (res && (res.status === 200 || res.status === 409)) cleaned += 1;
  }
  console.log(`\nCleaned up ${cleaned} of ${created.length} test bookings and requests.`);
  if (restoreStatus) {
    const res = await api(
      "PATCH",
      `/api/v1/admin/benches/${restoreStatus.id}`,
      { operationalStatus: restoreStatus.operationalStatus, note: restoreStatus.note },
      ADMIN,
    ).catch(() => null);
    console.log(res?.status === 200 ? "Put the bench's operational status back." : "Could not put the bench's operational status back.");
  }
  console.log(`${passed} passed, ${failed} failed.`);
  process.exit(failed ? 1 : 0);
}
