import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const BASE = process.env.QA_BASE_URL || "http://127.0.0.1:5173";

const TEST_EMAILS = [
  "qa12c-owner@inspire.test",
  "qa12c-reception@inspire.test",
  "qa12c-staff@inspire.test",
];
const OWNER_PW = "Inspire#Owner2026!";
const RECEPT_PW = "Inspire#Recept2026!";
const RECEPT_NEW_PW = "Inspire#ReceptNew99!";
const STAFF_PW = "Inspire#Staff2026!";

const createdBookingIds = [];
let originalRoom1Row = null;
let ownerCookie = "";

const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const tinyJpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0xff, 0xd9]);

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
  const setCookie = res.headers.get("set-cookie") || "";
  const cookiePair = setCookie.split(";")[0] || "";
  const body = await res.json();
  return { status: res.status, setCookie, cookie: cookiePair, body };
}

async function adminGet(cookie) {
  const res = await fetch(`${BASE}/api/admin`, {
    headers: cookie ? { cookie } : {},
  });
  return { status: res.status, body: await res.json() };
}

async function adminPost(cookie, payload) {
  const res = await fetch(`${BASE}/api/admin`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
}

async function runCase(name, fn) {
  await fn();
  console.log(`PASS ${name}`);
}

try {
  // Snapshot room 1 row in D1 so cleanRoom test leaves zero persistent diff
  const roomRows = d1Json("SELECT id, data FROM rooms WHERE id = 1;");
  originalRoom1Row = roomRows[0] ?? null;

  await runCase("RBAC-01 unauthenticated default-deny across auth & admin endpoints", async () => {
    const authRes = await fetch(`${BASE}/api/auth`);
    assert.equal(authRes.status, 200);
    const authBody = await authRes.json();
    assert.equal(authBody.authenticated, false);
    assert.equal(authBody.actor, null);

    assert.equal((await adminGet("")).status, 403);
    assert.equal((await adminPost("", { action: "cleanRoom", roomId: 1, cleanStatus: "clean" })).status, 403);

    const photoRes = await fetch(`${BASE}/api/room-photo?room=1`, {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: tinyJpegBytes,
    });
    assert.equal(photoRes.status, 403);

    const docRes = await fetch(`${BASE}/api/booking-document?id=INS-00000001&kind=cccd`);
    assert.equal(docRes.status, 403);

    // Spoofed ChatGPT Sites headers must be rejected (403) on standalone Workers
    const spoofedRes = await fetch(`${BASE}/api/admin`, {
      headers: {
        "oai-authenticated-user-id": "spoofed_uid",
        "oai-authenticated-user-email": "nhatlinhinspire@gmail.com",
      },
    });
    assert.equal(spoofedRes.status, 403);
  });

  await runCase("RBAC-02 CLI seed-admin-user.mjs hashes password with PBKDF2-SHA256 100k", async () => {
    execFileSync(
      process.execPath,
      [
        "./scripts/seed-admin-user.mjs",
        "--email",
        TEST_EMAILS[0],
        "--name",
        "QA Owner 12C",
        "--role",
        "owner",
      ],
      {
        env: { ...process.env, ADMIN_SEED_PASSWORD: OWNER_PW },
        stdio: "pipe",
      },
    );
    const rows = d1Json(
      `SELECT email, role, password_hash, active FROM users WHERE email='${TEST_EMAILS[0]}';`,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].role, "owner");
    assert.equal(Number(rows[0].active), 1);
    assert.match(
      rows[0].password_hash,
      /^pbkdf2_sha256\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/,
    );
    assert.equal(rows[0].password_hash.includes(OWNER_PW), false);
  });

  await runCase("RBAC-03 standalone login cookie security & invalid credentials 401", async () => {
    const wrongPw = await loginWithPassword(TEST_EMAILS[0], "WrongPassword123!");
    assert.equal(wrongPw.status, 401);
    assert.equal(wrongPw.setCookie, "");

    const missingEmail = await loginWithPassword("nobody-12c@inspire.test", OWNER_PW);
    assert.equal(missingEmail.status, 401);
    assert.equal(missingEmail.setCookie, "");

    const okLogin = await loginWithPassword(TEST_EMAILS[0], OWNER_PW);
    assert.equal(okLogin.status, 200);
    assert.equal(okLogin.body.actor?.role, "owner");
    assert.equal(okLogin.body.actor?.source, "session");
    assert.match(okLogin.setCookie, /^inspire_session=[0-9a-f]{64};/);
    assert.match(okLogin.setCookie, /HttpOnly/i);
    assert.match(okLogin.setCookie, /SameSite=Lax/i);
    ownerCookie = okLogin.cookie;

    // Raw token must never exist in D1 sessions table
    const rawToken = ownerCookie.split("=")[1];
    const leaked = d1Json(`SELECT id_hash FROM sessions WHERE id_hash='${rawToken}';`);
    assert.equal(leaked.length, 0);

    const who = await fetch(`${BASE}/api/auth`, { headers: { cookie: ownerCookie } });
    const whoBody = await who.json();
    assert.equal(whoBody.authenticated, true);
    assert.equal(whoBody.actor?.email, TEST_EMAILS[0]);
    assert.equal(whoBody.actor?.role, "owner");
  });

  let receptUserId = "";
  let staffUserId = "";
  let ownerUserId = "";

  await runCase("RBAC-04 owner user management, password validation & self-lockout protection", async () => {
    // Weak password rejected
    const weak = await adminPost(ownerCookie, {
      action: "createUser",
      name: "Weak User",
      email: TEST_EMAILS[1],
      role: "receptionist",
      password: "123",
    });
    assert.equal(weak.status, 400);

    // Create receptionist & staff
    assert.equal(
      (
        await adminPost(ownerCookie, {
          action: "createUser",
          name: "QA Le Tan",
          email: TEST_EMAILS[1],
          role: "receptionist",
          password: RECEPT_PW,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await adminPost(ownerCookie, {
          action: "createUser",
          name: "QA Nhan Vien",
          email: TEST_EMAILS[2],
          role: "staff",
          password: STAFF_PW,
        })
      ).status,
      200,
    );

    // Duplicate email rejected (409)
    assert.equal(
      (
        await adminPost(ownerCookie, {
          action: "createUser",
          name: "Dup",
          email: TEST_EMAILS[1],
          role: "staff",
          password: STAFF_PW,
        })
      ).status,
      409,
    );

    const dash = await adminGet(ownerCookie);
    assert.equal(dash.status, 200);
    assert.ok(Array.isArray(dash.body.users));
    const serializedUsers = JSON.stringify(dash.body.users);
    assert.equal(serializedUsers.includes("password_hash"), false);
    assert.equal(serializedUsers.includes("passwordHash"), false);
    assert.equal(serializedUsers.includes("pbkdf2_sha256"), false);

    ownerUserId = dash.body.users.find((u) => u.email === TEST_EMAILS[0])?.id;
    receptUserId = dash.body.users.find((u) => u.email === TEST_EMAILS[1])?.id;
    staffUserId = dash.body.users.find((u) => u.email === TEST_EMAILS[2])?.id;
    assert.ok(ownerUserId && receptUserId && staffUserId);

    // Self-lockout and self-demotion must be rejected (422)
    assert.equal(
      (await adminPost(ownerCookie, { action: "updateUser", userId: ownerUserId, active: false }))
        .status,
      422,
    );
    assert.equal(
      (await adminPost(ownerCookie, { action: "updateUser", userId: ownerUserId, role: "staff" }))
        .status,
      422,
    );
  });

  let testBookingId = "";

  await runCase("RBAC-05 create guest booking with PII & R2 documents for RBAC checks", async () => {
    const holdRes = await fetch(`${BASE}/api/booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room: 1,
        date: "2027-08-10",
        time: "08:00",
        plan: "4h",
        guests: 2,
        name: "TEST-12C Khach Bi Mat",
        phone: "0988776655",
        note: "Ghi chu rieng tu 12C",
      }),
    });
    const hold = await holdRes.json();
    assert.equal(holdRes.status, 201);
    testBookingId = hold.id;
    createdBookingIds.push(testBookingId);

    const fd = new FormData();
    fd.set("id", hold.id);
    fd.set("token", hold.token);
    fd.set("name", "TEST-12C Khach Bi Mat");
    fd.set("phone", "0988776655");
    fd.set("consent", "yes");
    fd.set("cccd", new File([pngBytes], "cccd.png", { type: "image/png" }));
    fd.set("receipt", new File([pngBytes], "receipt.png", { type: "image/png" }));
    const upRes = await fetch(`${BASE}/api/booking`, { method: "POST", body: fd });
    assert.equal(upRes.status, 201);
  });

  let receptCookie = "";
  let staffCookie = "";

  await runCase("RBAC-06 receptionist allowed on orders/docs/cleaning, denied 403 on owner actions", async () => {
    const login = await loginWithPassword(TEST_EMAILS[1], RECEPT_PW);
    assert.equal(login.status, 200);
    assert.equal(login.body.actor?.role, "receptionist");
    receptCookie = login.cookie;

    const dash = await adminGet(receptCookie);
    assert.equal(dash.status, 200);
    assert.equal(dash.body.users, undefined);
    const found = dash.body.bookings.find((b) => b.id === testBookingId);
    assert.equal(found?.data?.name, "TEST-12C Khach Bi Mat");
    assert.equal(found?.data?.phone, "0988776655");

    // Can view CCCD & receipt
    const docRes = await fetch(
      `${BASE}/api/booking-document?id=${encodeURIComponent(testBookingId)}&kind=cccd`,
      { headers: { cookie: receptCookie } },
    );
    assert.equal(docRes.status, 200);
    const docBytes = Buffer.from(await docRes.arrayBuffer());
    assert.equal(docBytes.equals(pngBytes), true);

    // Can confirm booking & update cleaning status
    assert.equal(
      (await adminPost(receptCookie, { action: "status", id: testBookingId, status: "confirmed" }))
        .status,
      200,
    );
    assert.equal(
      (
        await adminPost(receptCookie, {
          action: "cleanRoom",
          roomId: 1,
          cleanStatus: "cleaning",
        })
      ).status,
      200,
    );

    // Denied (403) on owner-only actions
    assert.equal(
      (await adminPost(receptCookie, { action: "deleteDocs", id: testBookingId })).status,
      403,
    );
    assert.equal(
      (await adminPost(receptCookie, { action: "room", room: dash.body.rooms[0] })).status,
      403,
    );
    assert.equal(
      (await adminPost(receptCookie, { action: "blocks", blocks: dash.body.blocks })).status,
      403,
    );
    assert.equal(
      (await adminPost(receptCookie, { action: "services", services: dash.body.services })).status,
      403,
    );
    assert.equal(
      (
        await adminPost(receptCookie, {
          action: "createUser",
          name: "Hack",
          email: "hack@inspire.test",
          role: "owner",
          password: "Password123!",
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await adminPost(receptCookie, {
          action: "updateUser",
          userId: receptUserId,
          role: "owner",
        })
      ).status,
      403,
    );
    const photoRes = await fetch(`${BASE}/api/room-photo?room=1`, {
      method: "POST",
      headers: { cookie: receptCookie, "Content-Type": "image/jpeg" },
      body: tinyJpegBytes,
    });
    assert.equal(photoRes.status, 403);
  });

  await runCase("RBAC-07 staff receives zero-PII schedule, allowed cleaning, denied 403 on orders & docs", async () => {
    const login = await loginWithPassword(TEST_EMAILS[2], STAFF_PW);
    assert.equal(login.status, 200);
    assert.equal(login.body.actor?.role, "staff");
    staffCookie = login.cookie;

    const dash = await adminGet(staffCookie);
    assert.equal(dash.status, 200);
    assert.equal(dash.body.users, undefined);
    const rawJson = JSON.stringify(dash.body);
    assert.equal(rawJson.includes("TEST-12C Khach Bi Mat"), false, "staff must not see guest name");
    assert.equal(rawJson.includes("0988776655"), false, "staff must not see guest phone");
    assert.equal(rawJson.includes("Ghi chu rieng tu 12C"), false, "staff must not see guest note");

    // Staff still sees non-PII occupancy window for Room 1
    const slot = dash.body.bookings.find((b) => b.id === testBookingId);
    assert.equal(slot?.room, 1);
    assert.equal(slot?.start, "2027-08-10T08:00");
    assert.equal(slot?.data?.name, "");
    assert.equal(slot?.data?.phone, "");
    assert.equal(slot?.data?.total, null);

    // Staff can update room cleaning status
    assert.equal(
      (await adminPost(staffCookie, { action: "cleanRoom", roomId: 1, cleanStatus: "clean" }))
        .status,
      200,
    );
    const afterClean = await adminGet(staffCookie);
    assert.equal(afterClean.body.rooms.find((r) => r.id === 1)?.cleanStatus, "clean");

    // Staff denied (403) on documents, booking status, rooms, blocks, services, users, room-photo
    const cccdRes = await fetch(
      `${BASE}/api/booking-document?id=${encodeURIComponent(testBookingId)}&kind=cccd`,
      { headers: { cookie: staffCookie } },
    );
    assert.equal(cccdRes.status, 403);
    const receiptRes = await fetch(
      `${BASE}/api/booking-document?id=${encodeURIComponent(testBookingId)}&kind=receipt`,
      { headers: { cookie: staffCookie } },
    );
    assert.equal(receiptRes.status, 403);
    assert.equal(
      (await adminPost(staffCookie, { action: "status", id: testBookingId, status: "cancelled" }))
        .status,
      403,
    );
    assert.equal(
      (await adminPost(staffCookie, { action: "deleteDocs", id: testBookingId })).status,
      403,
    );
    assert.equal(
      (await adminPost(staffCookie, { action: "room", room: dash.body.rooms[0] })).status,
      403,
    );
    assert.equal(
      (await adminPost(staffCookie, { action: "blocks", blocks: dash.body.blocks })).status,
      403,
    );
    assert.equal(
      (await adminPost(staffCookie, { action: "services", services: dash.body.services })).status,
      403,
    );
    assert.equal(
      (
        await adminPost(staffCookie, {
          action: "createUser",
          name: "StaffHack",
          email: "staffhack@inspire.test",
          role: "owner",
          password: "Password123!",
        })
      ).status,
      403,
    );
    const photoRes = await fetch(`${BASE}/api/room-photo?room=1`, {
      method: "POST",
      headers: { cookie: staffCookie, "Content-Type": "image/jpeg" },
      body: tinyJpegBytes,
    });
    assert.equal(photoRes.status, 403);
  });

  await runCase("RBAC-08 session revocation on account lock, password reset & logout", async () => {
    // Owner locks staff -> staff session revoked immediately & login rejected
    assert.equal(
      (await adminPost(ownerCookie, { action: "updateUser", userId: staffUserId, active: false }))
        .status,
      200,
    );
    assert.equal((await adminGet(staffCookie)).status, 403);
    assert.equal((await loginWithPassword(TEST_EMAILS[2], STAFF_PW)).status, 401);

    // Owner resets receptionist password -> old receptionist session revoked immediately
    assert.equal(
      (
        await adminPost(ownerCookie, {
          action: "updateUser",
          userId: receptUserId,
          password: RECEPT_NEW_PW,
        })
      ).status,
      200,
    );
    assert.equal((await adminGet(receptCookie)).status, 403);
    assert.equal((await loginWithPassword(TEST_EMAILS[1], RECEPT_PW)).status, 401);

    const newLogin = await loginWithPassword(TEST_EMAILS[1], RECEPT_NEW_PW);
    assert.equal(newLogin.status, 200);

    // Logout revokes session in D1 and clears cookie
    const logoutRes = await fetch(`${BASE}/api/auth`, {
      method: "POST",
      headers: {
        cookie: newLogin.cookie,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "logout" }),
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get("set-cookie") || "", /Max-Age=0/i);
    assert.equal((await adminGet(newLogin.cookie)).status, 403);
  });

  await runCase("RBAC-09 owner deletes R2 docs (verified 404) & cancels test booking", async () => {
    assert.equal(
      (await adminPost(ownerCookie, { action: "deleteDocs", id: testBookingId })).status,
      200,
    );
    const afterDeleteDoc = await fetch(
      `${BASE}/api/booking-document?id=${encodeURIComponent(testBookingId)}&kind=cccd`,
      { headers: { cookie: ownerCookie } },
    );
    assert.equal(afterDeleteDoc.status, 404);
    assert.equal(
      (await adminPost(ownerCookie, { action: "status", id: testBookingId, status: "cancelled" }))
        .status,
      200,
    );
  });

  console.log("ALL_AUTH_RBAC_TESTS_PASSED");
} finally {
  // Restore room 1 row in D1
  try {
    if (originalRoom1Row) {
      const escaped = String(originalRoom1Row.data).replace(/'/g, "''");
      d1Json(
        `INSERT INTO rooms(id, data) VALUES (1, '${escaped}') ON CONFLICT(id) DO UPDATE SET data=excluded.data;`,
      );
    } else {
      d1Json("DELETE FROM rooms WHERE id = 1;");
    }
  } catch {}

  // Remove QA test bookings
  if (createdBookingIds.length) {
    const idList = createdBookingIds.map((id) => `'${id}'`).join(",");
    d1Json(`DELETE FROM bookings WHERE id IN (${idList});`);
  }

  // Remove QA test sessions & users
  const emailList = TEST_EMAILS.map((e) => `'${e}'`).join(",");
  d1Json(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email IN (${emailList}));`);
  d1Json(`DELETE FROM users WHERE email IN (${emailList});`);
  console.log("CLEANED_AUTH_RBAC_FIXTURES");
}
