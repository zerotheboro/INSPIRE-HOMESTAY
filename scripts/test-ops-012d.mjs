import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const BASE = process.env.QA_BASE_URL || "http://127.0.0.1:5173";

const TEST_EMAILS = [
  "qa12d-owner@inspire.test",
  "qa12d-recept@inspire.test",
  "qa12d-staff@inspire.test",
];
const PW = "Inspire#Ops12D2026!";

const createdBookingIds = [];
let originalRoom5Row = null;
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

async function adminGet(cookie) {
  const res = await fetch(`${BASE}/api/admin`, { headers: { cookie } });
  return { status: res.status, body: await res.json() };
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

async function createWebHold(room, date, time, plan, tag) {
  const res = await fetch(`${BASE}/api/booking`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room,
      date,
      time,
      plan,
      guests: 2,
      name: `TEST-12D ${tag}`,
      phone: "0911223344",
      note: `TEST-12D ${tag}`,
    }),
  });
  const body = await res.json();
  if (res.status === 201 && body.id) createdBookingIds.push(body.id);
  return { status: res.status, body };
}

async function runCase(name, fn) {
  await fn();
  console.log(`PASS ${name}`);
}

try {
  originalRoom5Row = d1Json("SELECT id, data FROM rooms WHERE id = 5;")[0] ?? null;

  // Seed owner, receptionist, and staff test users
  for (const [idx, role] of ["owner", "receptionist", "staff"].entries()) {
    execFileSync(
      process.execPath,
      [
        "./scripts/seed-admin-user.mjs",
        "--email",
        TEST_EMAILS[idx],
        "--name",
        `QA 12D ${role}`,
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

  await runCase("T12D-01 multi-channel manual booking (zalo/facebook/phone/walk_in) & Room 09 rule", async () => {
    // Room 09 rejects 4h combo
    const badR9 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 9,
      plan: "4h",
      date: "2027-09-01",
      time: "10:00",
      name: "TEST-12D R9 Bad",
      phone: "0912345678",
      guests: 2,
    });
    assert.equal(badR9.status, 400);

    // Room 09 accepts daynight (700k) + 2 breakfast portions (100k) = 800k
    const okR9 = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 9,
      plan: "daynight",
      date: "2027-09-01",
      time: "14:00",
      name: "TEST-12D R9 Zalo",
      phone: "0912345678",
      guests: 4,
      breakfast: { "breakfast-bun-rieu": 2 },
      bbqRequested: true,
      note: "Check-in som neu phong trong",
    });
    assert.equal(okR9.status, 201);
    assert.equal(okR9.body.total, 800_000);

    // Verify channels facebook, phone, walk_in on Room 01..03
    for (const [i, ch] of ["facebook", "phone", "walk_in"].entries()) {
      const r = await adminPost(receptCookie, {
        action: "createManualBooking",
        channel: ch,
        roomId: i + 1,
        plan: "4h",
        date: "2027-09-02",
        time: "08:00",
        name: `TEST-12D ${ch}`,
        phone: "0912345679",
        guests: 2,
        initialStatus: ch === "phone" ? "pending" : "confirmed",
      });
      assert.equal(r.status, 201);
    }

    const dash = await adminGet(ownerCookie);
    const savedR9 = dash.body.bookings.find((b) => b.id === okR9.body.id);
    assert.equal(savedR9?.data?.source, "zalo");
    assert.equal(savedR9?.data?.isIncompleteHold, false);
    assert.equal(savedR9?.data?.paymentStatus, "paid_full");

    // Manual booking can be cancelled & restored cleanly without triggering BUG-010 422
    assert.equal(
      (await adminPost(ownerCookie, { action: "status", id: okR9.body.id, status: "cancelled" }))
        .status,
      200,
    );
    assert.equal(
      (await adminPost(ownerCookie, { action: "status", id: okR9.body.id, status: "confirmed" }))
        .status,
      200,
    );
  });

  await runCase("T12D-02 shared atomic overlap & 60m turnover buffer across Web & Manual channels", async () => {
    // Web guest holds Room 02 08:00-12:00 (cleaning 12:00-13:00)
    const web1 = await createWebHold(2, "2027-09-05", "08:00", "4h", "WEB-1");
    assert.equal(web1.status, 201);
    assert.equal(
      (await adminGet(ownerCookie)).body.bookings.find((b) => b.id === web1.body.id)?.data?.source,
      "website",
    );

    // Manual Zalo at 12:30 (<60m after 12:00) -> 409
    const manConflict = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 2,
      plan: "4h",
      date: "2027-09-05",
      time: "12:30",
      name: "TEST-12D Zalo Conflict",
      phone: "0912340001",
      guests: 2,
    });
    assert.equal(manConflict.status, 409);

    // Manual Zalo at 13:00 (exact 60m after 12:00 -> 13:00-17:00, cleaning 17:00-18:00) -> 201
    const manOk = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 2,
      plan: "4h",
      date: "2027-09-05",
      time: "13:00",
      name: "TEST-12D Zalo OK",
      phone: "0912340002",
      guests: 2,
    });
    assert.equal(manOk.status, 201);

    // Web guest at 17:30 (<60m after manual booking's 17:00 checkout) -> 409
    assert.equal((await createWebHold(2, "2027-09-05", "17:30", "4h", "WEB-BAD")).status, 409);
    // Web guest at 18:00 (exact 60m after 17:00) -> 201
    assert.equal((await createWebHold(2, "2027-09-05", "18:00", "4h", "WEB-OK")).status, 201);

    // Concurrent race: Web guest hold vs Receptionist walk-in manual booking on Room 03
    const [raceWeb, raceManual] = await Promise.all([
      createWebHold(3, "2027-09-06", "09:00", "4h", "RACE-WEB"),
      adminPost(receptCookie, {
        action: "createManualBooking",
        channel: "walk_in",
        roomId: 3,
        plan: "4h",
        date: "2027-09-06",
        time: "09:00",
        name: "TEST-12D Race Walkin",
        phone: "0912340003",
        guests: 2,
      }),
    ]);
    const statuses = [raceWeb.status, raceManual.status].sort();
    assert.deepEqual(statuses, [201, 409], "exactly one concurrent channel must win");

    // Manual booking into seeded NYE manual block (2026-12-31T14:00 Room 01) -> 409
    const blockConflict = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "phone",
      roomId: 1,
      plan: "daynight",
      date: "2026-12-31",
      time: "14:00",
      name: "TEST-12D Block Hit",
      phone: "0912340004",
      guests: 2,
    });
    assert.equal(blockConflict.status, 409);
  });

  await runCase("T12D-03 overtime surcharge 50k/hour & atomic checkout extension conflict guard", async () => {
    // Booking A on Room 04: 08:00-12:00 (230k)
    const a = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "walk_in",
      roomId: 4,
      plan: "4h",
      date: "2027-09-10",
      time: "08:00",
      name: "TEST-12D Surcharge A",
      phone: "0912340010",
      guests: 2,
    });
    assert.equal(a.status, 201);
    assert.equal(a.body.total, 230_000);

    // Booking B on Room 04: 14:00-18:00 (120m gap after 12:00)
    const b = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 4,
      plan: "4h",
      date: "2027-09-10",
      time: "14:00",
      name: "TEST-12D Surcharge B",
      phone: "0912340011",
      guests: 2,
    });
    assert.equal(b.status, 201);

    // Extend A by +1h (end 13:00, buffered end 14:00 == B.start 14:00) -> 200 (280k)
    const ext1 = await adminPost(receptCookie, {
      action: "surcharge",
      id: a.body.id,
      extraHours: 1,
      extendCheckout: true,
    });
    assert.equal(ext1.status, 200);
    assert.equal(ext1.body.end, "2027-09-10T13:00");
    assert.equal(ext1.body.surchargeAmount, 50_000);
    assert.equal(ext1.body.total, 280_000);

    // Extend A by +2h (end 14:00, buffered end 15:00 > B.start 14:00) -> 409 rejected!
    const ext2Bad = await adminPost(receptCookie, {
      action: "surcharge",
      id: a.body.id,
      extraHours: 2,
      extendCheckout: true,
    });
    assert.equal(ext2Bad.status, 409);

    // Verify A stayed at 13:00 & 280k after 409
    const after409 = (await adminGet(ownerCookie)).body.bookings.find((x) => x.id === a.body.id);
    assert.equal(after409?.end, "2027-09-10T13:00");
    assert.equal(after409?.data?.total, 280_000);

    // Surcharge +2h WITHOUT shifting checkout time (e.g. early check-in fee, end stays 13:00) -> 200 (330k, no compounding!)
    const extNoShift = await adminPost(receptCookie, {
      action: "surcharge",
      id: a.body.id,
      extraHours: 2,
      extendCheckout: false,
    });
    assert.equal(extNoShift.status, 200);
    assert.equal(extNoShift.body.end, "2027-09-10T13:00");
    assert.equal(extNoShift.body.surchargeAmount, 100_000);
    assert.equal(extNoShift.body.total, 330_000);

    // Reset extraHours to 0 -> returns to baseEnd 12:00 & baseTotal 230k
    const reset0 = await adminPost(receptCookie, {
      action: "surcharge",
      id: a.body.id,
      extraHours: 0,
      extendCheckout: true,
    });
    assert.equal(reset0.status, 200);
    assert.equal(reset0.body.end, "2027-09-10T12:00");
    assert.equal(reset0.body.surchargeAmount, 0);
    assert.equal(reset0.body.total, 230_000);
  });

  let creditBookingId = "";

  await runCase("T12D-04 cancelWithCredit (30-day retention) rejects incomplete hold & releases slot", async () => {
    // Active guest hold cannot be cancelled with credit (422)
    const hold = await createWebHold(5, "2027-09-12", "08:00", "4h", "HOLD-NOCREDIT");
    assert.equal(hold.status, 201);
    assert.equal(
      (await adminPost(ownerCookie, { action: "cancelWithCredit", id: hold.body.id })).status,
      422,
    );
    // Guest releases hold -> incomplete cancelled hold ALSO rejected (422)
    await fetch(`${BASE}/api/booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "release", id: hold.body.id, token: hold.body.token }),
    });
    assert.equal(
      (await adminPost(ownerCookie, { action: "cancelWithCredit", id: hold.body.id })).status,
      422,
    );

    // Completed booking on Room 01 daynight (600k) -> cancelWithCredit -> 200
    const paid = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "facebook",
      roomId: 1,
      plan: "daynight",
      date: "2027-09-15",
      time: "14:00",
      name: "TEST-12D Credit Guest",
      phone: "0933445566",
      guests: 2,
    });
    assert.equal(paid.status, 201);
    creditBookingId = paid.body.id;

    const cred = await adminPost(receptCookie, {
      action: "cancelWithCredit",
      id: creditBookingId,
      creditNote: "Khach doi lich vi ban cong tac",
    });
    assert.equal(cred.status, 200);
    assert.equal(cred.body.status, "credit_reserved");
    assert.equal(cred.body.creditAmount, 600_000);
    assert.equal(cred.body.creditCode, "BL-" + creditBookingId.slice(4));

    const daysDiff =
      (Date.parse(cred.body.creditExpiresAt) - Date.now()) / 86_400_000;
    assert.ok(daysDiff > 29.9 && daysDiff < 30.1, "credit expiry must be 30 days");

    // Slot 2027-09-15 Room 01 is immediately available for a new guest!
    const replacementGuest = await createWebHold(1, "2027-09-15", "14:00", "daynight", "SLOT-FREED");
    assert.equal(replacementGuest.status, 201);
  });

  await runCase("T12D-05 30-day credit redemption, anti-double-spend & expiry guard", async () => {
    // Redeem creditBookingId onto a new manual phone booking on 2027-09-20
    const rebook = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "phone",
      roomId: 1,
      plan: "daynight",
      date: "2027-09-20",
      time: "14:00",
      name: "TEST-12D Credit Guest",
      phone: "0933445566",
      guests: 2,
      redeemCreditId: creditBookingId,
    });
    assert.equal(rebook.status, 201);

    // Second attempt to redeem the same credit -> 422 rejected
    const doubleSpend = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "phone",
      roomId: 2,
      plan: "daynight",
      date: "2027-09-21",
      time: "14:00",
      name: "TEST-12D Double Spend",
      phone: "0933445566",
      guests: 2,
      redeemCreditId: creditBookingId,
    });
    assert.equal(doubleSpend.status, 422);

    // Attempt to restore old redeemed credit booking -> 422 rejected
    assert.equal(
      (await adminPost(ownerCookie, { action: "status", id: creditBookingId, status: "confirmed" }))
        .status,
      422,
    );

    // Expired credit (>30 days) -> 422 rejected
    const expSrc = await adminPost(ownerCookie, {
      action: "createManualBooking",
      channel: "zalo",
      roomId: 6,
      plan: "4h",
      date: "2027-09-22",
      time: "08:00",
      name: "TEST-12D Expired Credit",
      phone: "0944556677",
      guests: 2,
    });
    assert.equal(expSrc.status, 201);
    assert.equal(
      (await adminPost(ownerCookie, { action: "cancelWithCredit", id: expSrc.body.id })).status,
      200,
    );
    d1Json(
      `UPDATE bookings SET data = json_set(data, '$.creditExpiresAt', '2020-01-01T00:00:00.000Z') WHERE id = '${expSrc.body.id}';`,
    );
    const useExpired = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "phone",
      roomId: 6,
      plan: "4h",
      date: "2027-09-23",
      time: "08:00",
      name: "TEST-12D Expired Try",
      phone: "0944556677",
      guests: 2,
      redeemCreditId: expSrc.body.id,
    });
    assert.equal(useExpired.status, 422);
  });

  await runCase("T12D-06 stayStatus check-out flags room dirty & staff denied 403 with zero PII leak", async () => {
    const stayBooking = await adminPost(receptCookie, {
      action: "createManualBooking",
      channel: "walk_in",
      roomId: 5,
      plan: "4h",
      date: "2027-09-25",
      time: "08:00",
      name: "TEST-12D Bi Mat Walkin",
      phone: "0977889900",
      guests: 2,
    });
    assert.equal(stayBooking.status, 201);

    assert.equal(
      (
        await adminPost(receptCookie, {
          action: "stayStatus",
          id: stayBooking.body.id,
          stayStatus: "checked_in",
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await adminPost(receptCookie, {
          action: "stayStatus",
          id: stayBooking.body.id,
          stayStatus: "checked_out",
        })
      ).status,
      200,
    );

    // Room 05 is automatically marked dirty for housekeeping staff!
    const staffDash = await adminGet(staffCookie);
    assert.equal(staffDash.status, 200);
    assert.equal(staffDash.body.rooms.find((r) => r.id === 5)?.cleanStatus, "dirty");

    // Zero PII / financial leak to staff
    const serialized = JSON.stringify(staffDash.body);
    assert.equal(serialized.includes("TEST-12D Bi Mat Walkin"), false);
    assert.equal(serialized.includes("0977889900"), false);
    assert.equal(serialized.includes("creditCode"), false);
    assert.equal(serialized.includes("surchargeAmount"), false);

    // Staff denied 403 on all 012-D booking mutations
    assert.equal(
      (
        await adminPost(staffCookie, {
          action: "createManualBooking",
          channel: "zalo",
          roomId: 5,
          plan: "4h",
          date: "2027-09-26",
          time: "08:00",
          name: "Staff Hack",
          phone: "0900000000",
          guests: 2,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await adminPost(staffCookie, {
          action: "surcharge",
          id: stayBooking.body.id,
          extraHours: 1,
          extendCheckout: true,
        })
      ).status,
      403,
    );
    assert.equal(
      (await adminPost(staffCookie, { action: "cancelWithCredit", id: stayBooking.body.id }))
        .status,
      403,
    );
    assert.equal(
      (
        await adminPost(staffCookie, {
          action: "stayStatus",
          id: stayBooking.body.id,
          stayStatus: "checked_in",
        })
      ).status,
      403,
    );
  });

  console.log("ALL_TASK_012D_TESTS_PASSED");
} finally {
  try {
    if (originalRoom5Row) {
      const escaped = String(originalRoom5Row.data).replace(/'/g, "''");
      d1Json(
        `INSERT INTO rooms(id, data) VALUES (5, '${escaped}') ON CONFLICT(id) DO UPDATE SET data=excluded.data;`,
      );
    } else {
      d1Json("DELETE FROM rooms WHERE id = 5;");
    }
  } catch {}

  if (createdBookingIds.length) {
    const idList = [...new Set(createdBookingIds)].map((id) => `'${id}'`).join(",");
    d1Json(`DELETE FROM bookings WHERE id IN (${idList});`);
  }

  const emailList = TEST_EMAILS.map((e) => `'${e}'`).join(",");
  d1Json(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN (${emailList}));`);
  d1Json(`DELETE FROM users WHERE email IN (${emailList});`);
  console.log(`CLEANED_012D_BOOKINGS=${new Set(createdBookingIds).size}`);
}
