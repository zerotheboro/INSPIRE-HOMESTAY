import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const BASE = process.env.QA_BASE_URL || "http://127.0.0.1:5173";

const TEST_EMAILS = [
  "qa12e-owner@inspire.test",
  "qa12e-recept@inspire.test",
  "qa12e-staff@inspire.test",
];
const PW = "Inspire#Rep12E2026!";

const createdBookingIds = [];
let ownerCookie = "";
let receptCookie = "";
let staffCookie = "";

function d1Json(sql) {
  const stdout = execFileSync(
    process.execPath,
    [
      "--import",
      "./scripts/sites-env.mjs",
      "./node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "DB",
      "--local",
      "--config",
      "dist/server/wrangler.json",
      "--persist-to",
      ".wrangler/state",
      "--json",
      "--command",
      sql,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  const parsed = JSON.parse(stdout);
  return parsed[0]?.results ?? [];
}

async function loginWithPassword(email, password) {
  const res = await fetch(`${BASE}/api/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "login", email, password }),
  });
  assert.equal(res.status, 200, `login failed for ${email}`);
  const cookie = (res.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(cookie);
  return cookie;
}

async function adminPost(cookie, payload) {
  const res = await fetch(`${BASE}/api/admin`, {
    method: "POST",
    headers: {
      cookie,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if ((res.status === 200 || res.status === 201) && body.id && String(body.id).startsWith("INS-")) {
    createdBookingIds.push(body.id);
  }
  return { status: res.status, body };
}

async function getReport(cookie, from, to) {
  const qs = new URLSearchParams();
  if (from !== undefined) qs.set("from", from);
  if (to !== undefined) qs.set("to", to);
  const res = await fetch(`${BASE}/api/admin/reports?${qs.toString()}`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: res.status, body: await res.json() };
}

async function runCase(name, fn) {
  await fn();
  console.log(`PASS ${name}`);
}

try {
  for (const [idx, role] of ["owner", "receptionist", "staff"].entries()) {
    execFileSync(
      process.execPath,
      [
        "./scripts/seed-admin-user.mjs",
        "--email",
        TEST_EMAILS[idx],
        "--name",
        `QA 12E ${role}`,
        "--role",
        role,
      ],
      {
        env: { ...process.env, ADMIN_SEED_PASSWORD: PW },
        stdio: "pipe",
      },
    );
  }

  ownerCookie = await loginWithPassword(TEST_EMAILS[0], PW);
  receptCookie = await loginWithPassword(TEST_EMAILS[1], PW);
  staffCookie = await loginWithPassword(TEST_EMAILS[2], PW);

  await runCase("T12E-01 strict owner-only RBAC (403 for unauth/receptionist/staff, 200 for owner) & range validation", async () => {
    assert.equal((await getReport("", "2027-10-01", "2027-10-05")).status, 403);
    assert.equal((await getReport(receptCookie, "2027-10-01", "2027-10-05")).status, 403);
    assert.equal((await getReport(staffCookie, "2027-10-01", "2027-10-05")).status, 403);

    assert.equal((await getReport(ownerCookie, "2027-10-05", "2027-10-01")).status, 400);
    assert.equal((await getReport(ownerCookie, "2027-02-30", "2027-03-01")).status, 400);
    assert.equal((await getReport(ownerCookie, "2027-01-01", "2029-01-01")).status, 400);

    const ok = await getReport(ownerCookie, "2027-10-01", "2027-10-05");
    assert.equal(ok.status, 200);
    assert.equal(ok.body.report.range.days, 5);
    assert.equal(ok.body.report.occupancy.rooms.length, 9);
  });

  await runCase("T12E-02 revenue split (room, breakfast, 50k/h surcharge, pending, channels) & zero PII", async () => {
    // 1. Confirmed Room 01 daynight (600k) + 2 breakfast (100k) + 2 extra hours (100k) = 800k via Zalo
    //    2027-10-01 14:00 -> base end 2027-10-02 11:00 -> extended end 2027-10-02 13:00 (total 23h: 10h on Oct 1 + 13h on Oct 2)
    const b1 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 1,
      plan: "daynight",
      date: "2027-10-01",
      time: "14:00",
      name: "TEST-12E Secret Guest One",
      phone: "0988112233",
      guests: 2,
      breakfast: { "breakfast-bun-rieu": 2 },
      extraHours: 2,
      initialStatus: "confirmed",
    });
    assert.equal(b1.status, 201);
    assert.equal(b1.body.total, 800_000);

    // 2. Confirmed Room 02 4h (230k) via Facebook on 2027-10-01 08:00-12:00 (4h)
    const b2 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "facebook",
      roomId: 2,
      plan: "4h",
      date: "2027-10-01",
      time: "08:00",
      name: "TEST-12E Secret Guest Two",
      phone: "0988445566",
      guests: 2,
      initialStatus: "confirmed",
    });
    assert.equal(b2.status, 201);
    assert.equal(b2.body.total, 230_000);

    // 3. Pending Room 03 8h (350k) via Phone on 2027-10-01 08:00-16:00 (must NOT count in confirmed revenue or occupancy!)
    const b3 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "phone",
      roomId: 3,
      plan: "8h",
      date: "2027-10-01",
      time: "08:00",
      name: "TEST-12E Pending Guest",
      phone: "0988778899",
      guests: 2,
      initialStatus: "pending",
    });
    assert.equal(b3.status, 201);

    // 4. Credit reserved booking on Room 04 (500k) -> redeemed onto Room 05 (500k) via Walk-in
    const b4 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "website",
      roomId: 4,
      plan: "daynight",
      date: "2027-10-03",
      time: "14:00",
      name: "TEST-12E Credit Origin",
      phone: "0988990011",
      guests: 2,
      initialStatus: "confirmed",
    });
    assert.equal(b4.status, 201);
    assert.equal(
      (await adminPost(ownerCookie, { action: "cancelWithCredit", id: b4.body.id })).status,
      200,
    );

    const b5 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "walk_in",
      roomId: 5,
      plan: "daynight",
      date: "2027-10-04",
      time: "14:00",
      name: "TEST-12E Credit Redeemed",
      phone: "0988990011",
      guests: 2,
      initialStatus: "confirmed",
      redeemCreditId: b4.body.id,
    });
    assert.equal(b5.status, 201);

    // 5. Active (unredeemed) 30-day credit on Room 06 (230k)
    const b6 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 6,
      plan: "4h",
      date: "2027-10-04",
      time: "08:00",
      name: "TEST-12E Credit Active",
      phone: "0988001122",
      guests: 2,
      initialStatus: "confirmed",
    });
    assert.equal(b6.status, 201);
    assert.equal(
      (await adminPost(ownerCookie, { action: "cancelWithCredit", id: b6.body.id })).status,
      200,
    );

    const repRes = await getReport(ownerCookie, "2027-10-01", "2027-10-05");
    assert.equal(repRes.status, 200);
    const rep = repRes.body.report;

    // Revenue checks: b1 (800k) + b2 (230k) + b5 (500k) = 1,530,000 gross
    // Credit applied on b5 = 500,000 -> netCashRevenue = 1,030,000!
    assert.equal(rep.revenue.confirmedCount, 3);
    assert.equal(rep.revenue.grossConfirmedRevenue, 1_530_000);
    assert.equal(rep.revenue.creditAppliedTotal, 500_000);
    assert.equal(rep.revenue.netCashRevenue, 1_030_000);
    assert.equal(rep.revenue.roomRevenue, 600_000 + 230_000 + 500_000);
    assert.equal(rep.revenue.breakfastRevenue, 100_000);
    assert.equal(rep.revenue.surchargeRevenue, 100_000);
    assert.equal(rep.revenue.totalExtraHours, 2);
    assert.equal(rep.revenue.pendingCount, 1);
    assert.equal(rep.revenue.pendingRevenue, 350_000);

    // Credit bucket checks: b6 active (230k), b4 redeemed (500k)
    assert.equal(rep.credits.totalCount, 2);
    assert.equal(rep.credits.activeCount, 1);
    assert.equal(rep.credits.activeAmount, 230_000);
    assert.equal(rep.credits.redeemedCount, 1);
    assert.equal(rep.credits.redeemedAmount, 500_000);

    // Channel checks
    const zaloCh = rep.channels.find((c) => c.channel === "zalo");
    const fbCh = rep.channels.find((c) => c.channel === "facebook");
    const walkCh = rep.channels.find((c) => c.channel === "walk_in");
    assert.equal(zaloCh?.revenue, 800_000);
    assert.equal(fbCh?.revenue, 230_000);
    assert.equal(walkCh?.revenue, 500_000);

    // Zero PII leak in report payload
    const raw = JSON.stringify(repRes.body);
    assert.equal(raw.includes("TEST-12E Secret Guest One"), false);
    assert.equal(raw.includes("0988112233"), false);
    assert.equal(raw.includes("0988445566"), false);
  });

  await runCase("T12E-03 cross-day occupancy hour clipping across Oct 01 & Oct 02", async () => {
    // On Oct 01 alone:
    // - Room 01 (14:00 -> next day 13:00): 10.0h on Oct 01 (41.7%)
    // - Room 02 (08:00 -> 12:00): 4.0h on Oct 01 (16.7%)
    // - Room 03 (pending): 0.0h
    const oct1 = (await getReport(ownerCookie, "2027-10-01", "2027-10-01")).body.report;
    const r1Oct1 = oct1.occupancy.rooms.find((r) => r.roomId === 1);
    const r2Oct1 = oct1.occupancy.rooms.find((r) => r.roomId === 2);
    const r3Oct1 = oct1.occupancy.rooms.find((r) => r.roomId === 3);
    assert.equal(r1Oct1?.occupiedHours, 10);
    assert.equal(r1Oct1?.occupancyPct, 41.7);
    assert.equal(r2Oct1?.occupiedHours, 4);
    assert.equal(r3Oct1?.occupiedHours, 0);

    // On Oct 02 alone:
    // - Room 01 continues from 00:00 -> 13:00 (13.0h, 54.2%), even though booking started on Oct 01!
    const oct2 = (await getReport(ownerCookie, "2027-10-02", "2027-10-02")).body.report;
    const r1Oct2 = oct2.occupancy.rooms.find((r) => r.roomId === 1);
    assert.equal(r1Oct2?.occupiedHours, 13);
    assert.equal(r1Oct2?.occupancyPct, 54.2);
    // Revenue of b1 was attributed to start date Oct 01, so Oct 02 confirmed revenue = 0
    assert.equal(oct2.revenue.grossConfirmedRevenue, 0);
  });

  console.log("ALL_TASK_012E_TESTS_PASSED");
} finally {
  if (createdBookingIds.length) {
    const idList = [...new Set(createdBookingIds)].map((id) => `'${id}'`).join(",");
    d1Json(`DELETE FROM bookings WHERE id IN (${idList});`);
  }
  const emailList = TEST_EMAILS.map((e) => `'${e}'`).join(",");
  d1Json(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN (${emailList}));`);
  d1Json(`DELETE FROM users WHERE email IN (${emailList});`);
  console.log(`CLEANED_012E_BOOKINGS=${new Set(createdBookingIds).size}`);
}
