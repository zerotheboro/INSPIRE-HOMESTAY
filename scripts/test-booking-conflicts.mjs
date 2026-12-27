import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const BASE = process.env.QA_BASE_URL || "http://127.0.0.1:5173";
const createdIds = [];
let adminCookie = "";
let originalBlocks = [];

const pngBytes = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

function d1Sql(sql) {
  execFileSync(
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
      "--command",
      sql,
    ],
    { stdio: "pipe" },
  );
}

async function loginAdmin() {
  const res = await fetch(`${BASE}/signin-with-chatgpt?return_to=%2Fadmin`, {
    redirect: "manual",
  });
  assert.equal(res.status, 302, "dev admin sign-in must redirect");
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie, "dev admin sign-in must set cookie");
  adminCookie = cookie;
  const check = await fetch(`${BASE}/api/admin`, { headers: { cookie } });
  assert.equal(check.status, 200, "dev admin must be authorized");
  const data = await check.json();
  originalBlocks = data.blocks;
}

async function createHold(room, date, time, plan, tag) {
  const res = await fetch(`${BASE}/api/booking`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      room,
      date,
      time,
      plan,
      guests: 2,
      name: `TEST-QA06 ${tag}`,
      phone: "0900000006",
      note: `TEST-QA06 ${tag}`,
    }),
  });
  const body = await res.json();
  if (res.status === 201 && body.id) createdIds.push(body.id);
  return { status: res.status, body };
}

async function uploadDocs(id, token, tag) {
  const fd = new FormData();
  fd.set("id", id);
  fd.set("token", token);
  fd.set("name", `TEST-QA06 ${tag}`);
  fd.set("phone", "0900000006");
  fd.set("consent", "yes");
  fd.set("cccd", new File([pngBytes], "fake_cccd.png", { type: "image/png" }));
  fd.set("receipt", new File([pngBytes], "fake_receipt.png", { type: "image/png" }));
  const res = await fetch(`${BASE}/api/booking`, { method: "POST", body: fd });
  return { status: res.status, body: await res.json() };
}

async function adminPost(payload) {
  const res = await fetch(`${BASE}/api/admin`, {
    method: "POST",
    headers: { cookie: adminCookie, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return { status: res.status, body: await res.json() };
}

async function getAdminBookings() {
  const res = await fetch(`${BASE}/api/admin`, {
    headers: { cookie: adminCookie },
  });
  assert.equal(res.status, 200);
  return (await res.json()).bookings;
}

async function runCase(name, fn) {
  await fn();
  console.log(`PASS ${name}`);
}

try {
  await loginAdmin();

  // TC-01: Two guests concurrently hold the same room -> only one succeeds
  await runCase("TC-01 concurrent holds same room", async () => {
    const [a, b] = await Promise.all([
      createHold(2, "2027-04-01", "10:00", "4h", "TC01-A"),
      createHold(2, "2027-04-01", "10:00", "4h", "TC01-B"),
    ]);
    const statuses = [a.status, b.status].sort();
    assert.deepEqual(statuses, [201, 409]);
  });

  // TC-02 & TC-03: Admin restores cancelled -> confirmed / pending while active hold exists -> 409
  await runCase("TC-02 & TC-03 admin restore into active hold rejected (409)", async () => {
    const a = await createHold(1, "2027-04-02", "14:00", "daynight", "TC02-A");
    assert.equal(a.status, 201);
    const upA = await uploadDocs(a.body.id, a.body.token, "TC02-A");
    assert.equal(upA.status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "confirmed" })).status, 200);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);

    const b = await createHold(1, "2027-04-02", "14:00", "daynight", "TC02-B");
    assert.equal(b.status, 201);

    const tc02 = await adminPost({ action: "status", id: a.body.id, status: "confirmed" });
    assert.equal(tc02.status, 409);
    assert.match(tc02.body.error, /Không thể cập nhật đơn/);

    const tc03 = await adminPost({ action: "status", id: a.body.id, status: "pending" });
    assert.equal(tc03.status, 409);

    const bookings = await getAdminBookings();
    assert.equal(bookings.find((x) => x.id === a.body.id)?.status, "cancelled");
    assert.equal(bookings.find((x) => x.id === b.body.id)?.status, "holding");

    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // TC-04: Admin restores cancelled booking when overlapping hold has expired -> 200
  await runCase("TC-04 admin restore when overlapping hold expired", async () => {
    const a = await createHold(3, "2027-04-03", "14:00", "daynight", "TC04-A");
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "TC04-A")).status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);

    const b = await createHold(3, "2027-04-03", "14:00", "daynight", "TC04-B");
    assert.equal(b.status, 201);
    // Expire hold B in local D1
    d1Sql(
      `UPDATE bookings SET data=json_set(data,'$.holdExpires','2020-01-01T00:00:00.000Z') WHERE id='${b.body.id}';`,
    );

    const restore = await adminPost({ action: "status", id: a.body.id, status: "confirmed" });
    assert.equal(restore.status, 200);
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // TC-05: Admin confirms current pending booking with no conflicts -> 200
  await runCase("TC-05 admin confirms pending booking", async () => {
    const a = await createHold(4, "2027-04-04", "10:00", "4h", "TC05");
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "TC05")).status, 201);
    const conf = await adminPost({ action: "status", id: a.body.id, status: "confirmed" });
    assert.equal(conf.status, 200);
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // TC-06: Two bookings different rooms, same time -> allowed
  await runCase("TC-06 different rooms same time allowed", async () => {
    const a = await createHold(5, "2027-04-05", "10:00", "4h", "TC06-R5");
    const b = await createHold(6, "2027-04-05", "10:00", "4h", "TC06-R6");
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
  });

  // TC-07: Same room non-overlapping times -> allowed
  await runCase("TC-07 same room non-overlapping allowed", async () => {
    const a = await createHold(5, "2027-04-06", "08:00", "4h", "TC07-A");
    const b = await createHold(5, "2027-04-06", "14:00", "4h", "TC07-B");
    assert.equal(a.status, 201);
    assert.equal(b.status, 201);
  });

  // TC-08: Same room partial overlap -> rejected (409)
  await runCase("TC-08 partial overlap rejected", async () => {
    const a = await createHold(6, "2027-04-07", "10:00", "4h", "TC08-A");
    assert.equal(a.status, 201);
    const b = await createHold(6, "2027-04-07", "12:00", "4h", "TC08-B");
    assert.equal(b.status, 409);
  });

  // TC-09: New booking strictly inside existing booking -> rejected (409)
  await runCase("TC-09 booking inside existing rejected", async () => {
    const a = await createHold(6, "2027-04-08", "08:00", "8h", "TC09-A");
    assert.equal(a.status, 201);
    const b = await createHold(6, "2027-04-08", "10:00", "4h", "TC09-B");
    assert.equal(b.status, 409);
  });

  // TC-10: New booking wraps existing booking -> rejected (409)
  await runCase("TC-10 booking wrapping existing rejected", async () => {
    const a = await createHold(6, "2027-04-09", "10:00", "4h", "TC10-A");
    assert.equal(a.status, 201);
    const b = await createHold(6, "2027-04-09", "08:00", "8h", "TC10-B");
    assert.equal(b.status, 409);
  });

  // TC-11: 60-minute cleaning turnover buffer (D04) between bookings (both forward & reverse)
  await runCase("TC-11 60-min cleaning turnover buffer (forward & reverse)", async () => {
    const a = await createHold(6, "2027-04-10", "08:00", "4h", "TC11-A"); // 08:00-12:00 (cleaning 12:00-13:00)
    assert.equal(a.status, 201);
    const touch = await createHold(6, "2027-04-10", "12:00", "4h", "TC11-Touch"); // 0m gap -> 409
    assert.equal(touch.status, 409);
    const gap59 = await createHold(6, "2027-04-10", "12:59", "4h", "TC11-59m"); // 59m gap -> 409
    assert.equal(gap59.status, 409);
    const gap60 = await createHold(6, "2027-04-10", "13:00", "4h", "TC11-60m"); // 60m gap (13:00-17:00) -> 201
    assert.equal(gap60.status, 201);

    // Reverse order: existing later booking 13:00-17:00 on room 5, try booking earlier slots
    const later = await createHold(5, "2027-04-10", "13:00", "4h", "TC11-RevLater");
    assert.equal(later.status, 201);
    assert.equal((await createHold(5, "2027-04-10", "09:00", "4h", "TC11-Rev0m")).status, 409); // ends 13:00
    assert.equal((await createHold(5, "2027-04-10", "08:01", "4h", "TC11-Rev59m")).status, 409); // ends 12:01
    assert.equal((await createHold(5, "2027-04-10", "08:00", "4h", "TC11-Rev60m")).status, 201); // ends 12:00 -> 60m gap
  });

  // TC-12: Admin restores cancelled booking into an active manual block -> rejected (409)
  await runCase("TC-12 admin restore into manual block rejected", async () => {
    const a = await createHold(8, "2027-04-11", "10:00", "4h", "TC12-A");
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "TC12-A")).status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);

    const blk = [
      ...originalBlocks,
      { id: "qa06-block-tc12", room: 8, start: "2027-04-11T09:00", end: "2027-04-11T15:00", note: "TEST-QA06" },
    ];
    assert.equal((await adminPost({ action: "blocks", blocks: blk })).status, 200);

    const restore = await adminPost({ action: "status", id: a.body.id, status: "confirmed" });
    assert.equal(restore.status, 409);

    // Also verify guest cannot book into manual block
    const guestIntoBlock = await createHold(8, "2027-04-11", "10:00", "4h", "TC12-Guest");
    assert.equal(guestIntoBlock.status, 409);

    assert.equal((await adminPost({ action: "blocks", blocks: originalBlocks })).status, 200);
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // TC-13: Admin blocks room that has active holding / pending / confirmed booking -> rejected (409)
  await runCase("TC-13 manual block conflicting with holding/pending/confirmed rejected", async () => {
    const h = await createHold(8, "2027-04-12", "10:00", "4h", "TC13-Hold");
    assert.equal(h.status, 201);
    const blk = [
      ...originalBlocks,
      { id: "qa06-block-tc13", room: 8, start: "2027-04-12T11:00", end: "2027-04-12T13:00", note: "TEST-QA06" },
    ];
    // Conflict with holding
    assert.equal((await adminPost({ action: "blocks", blocks: blk })).status, 409);
    // Conflict with pending
    assert.equal((await uploadDocs(h.body.id, h.body.token, "TC13-Hold")).status, 201);
    assert.equal((await adminPost({ action: "blocks", blocks: blk })).status, 409);
    // Conflict with confirmed
    assert.equal((await adminPost({ action: "status", id: h.body.id, status: "confirmed" })).status, 200);
    assert.equal((await adminPost({ action: "blocks", blocks: blk })).status, 409);
    // Verify booking was NOT auto-cancelled
    const bookings = await getAdminBookings();
    assert.equal(bookings.find((x) => x.id === h.body.id)?.status, "confirmed");
    await adminPost({ action: "deleteDocs", id: h.body.id });
  });

  // TC-14: Admin cancels booking -> releases room for next guest
  await runCase("TC-14 admin cancel releases slot", async () => {
    const a = await createHold(8, "2027-04-13", "10:00", "4h", "TC14-A");
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "TC14-A")).status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);
    const b = await createHold(8, "2027-04-13", "10:00", "4h", "TC14-B");
    assert.equal(b.status, 201);
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // TC-15: Valid document upload transitions holding -> pending and idempotent retry returns 200
  await runCase("TC-15 valid upload holding->pending + idempotent retry", async () => {
    const a = await createHold(8, "2027-04-14", "10:00", "4h", "TC15");
    assert.equal(a.status, 201);
    const up1 = await uploadDocs(a.body.id, a.body.token, "TC15");
    assert.equal(up1.status, 201);
    assert.equal(up1.body.status, "pending");
    const up2 = await uploadDocs(a.body.id, a.body.token, "TC15");
    assert.equal(up2.status, 200);
    assert.equal(up2.body.status, "pending");
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // TC-16: Concurrent admin restore vs guest hold -> never both occupying the room
  await runCase("TC-16 concurrent admin restore vs guest hold atomic", async () => {
    const a = await createHold(8, "2027-04-15", "14:00", "daynight", "TC16-A");
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "TC16-A")).status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);

    const [restoreRes, guestRes] = await Promise.all([
      adminPost({ action: "status", id: a.body.id, status: "confirmed" }),
      createHold(8, "2027-04-15", "14:00", "daynight", "TC16-B"),
    ]);

    const winners = (restoreRes.status === 200 ? 1 : 0) + (guestRes.status === 201 ? 1 : 0);
    assert.equal(winners, 1, `Expected exactly 1 winner, got restore=${restoreRes.status} guest=${guestRes.status}`);

    const dataRes = await (await fetch(`${BASE}/api/data`)).json();
    const overlapping = dataRes.busy.filter(
      (x) => x.room === 8 && x.start < "2027-04-16T11:00" && x.end > "2027-04-15T14:00",
    );
    assert.equal(overlapping.length, 1, "DB must have exactly 1 active slot for room 8");
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  console.log("TASK006_16_TESTS_PASSED");

  // Extra Task 006 coverage: expired hold not in /api/data + failed finish leaves no R2 file
  await runCase("T06-EXTRA expired hold not busy & failed upload leaves no R2 doc", async () => {
    const h = await createHold(5, "2027-04-16", "10:00", "4h", "T06-EXP");
    assert.equal(h.status, 201);
    d1Sql(
      `UPDATE bookings SET data=json_set(data,'$.holdExpires','2020-01-01T00:00:00.000Z') WHERE id='${h.body.id}';`,
    );
    const dataRes = await (await fetch(`${BASE}/api/data`)).json();
    assert.equal(
      dataRes.busy.some((x) => x.room === 5 && x.start === "2027-04-16T10:00"),
      false,
      "expired hold must not appear in /api/data busy",
    );
    const failUp = await uploadDocs(h.body.id, h.body.token, "T06-EXP");
    assert.equal(failUp.status, 409);
    const docCheck = await fetch(
      `${BASE}/api/booking-document?id=${encodeURIComponent(h.body.id)}&kind=cccd`,
      { headers: { cookie: adminCookie } },
    );
    assert.equal(docCheck.status, 404);
  });

  // Extra Task 006 coverage: concurrent upload (holding->pending) vs admin manual block
  await runCase("T06-EXTRA concurrent upload vs admin block never both occupy", async () => {
    const h = await createHold(5, "2027-04-17", "10:00", "4h", "T06-RACE");
    assert.equal(h.status, 201);
    const blk = [
      ...originalBlocks,
      { id: "qa07-block-race", room: 5, start: "2027-04-17T10:00", end: "2027-04-17T14:00", note: "TEST-QA07" },
    ];
    const [upRes, blkRes] = await Promise.all([
      uploadDocs(h.body.id, h.body.token, "T06-RACE"),
      adminPost({ action: "blocks", blocks: blk }),
    ]);
    assert.equal(upRes.status, 201);
    assert.equal(blkRes.status, 409);
    await adminPost({ action: "deleteDocs", id: h.body.id });
  });

  // BUG-010 TC-01, TC-02, TC-03, TC-10, TC-11: incomplete cancelled hold cannot be confirmed/pending
  await runCase("BUG010 TC-01/02/03/10/11 incomplete cancelled hold rejected & slot free", async () => {
    const h = await createHold(2, "2027-04-18", "10:00", "4h", "B10-HOLD");
    assert.equal(h.status, 201);
    const rel = await fetch(`${BASE}/api/booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "release", id: h.body.id, token: h.body.token }),
    });
    assert.equal(rel.status, 200);

    // TC-10: admin payload flags isIncompleteHold without leaking hashes/documents
    const before = (await getAdminBookings()).find((x) => x.id === h.body.id);
    assert.equal(before?.status, "cancelled");
    assert.equal(before?.data?.isIncompleteHold, true);
    assert.equal("holdTokenHash" in before.data, false);
    assert.equal("completionTokenHash" in before.data, false);

    // TC-01: admin cannot confirm
    const c1 = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(c1.status, 422);
    assert.match(c1.body.error, /Không thể xác nhận phiên giữ phòng đã hủy/);

    // TC-02: admin cannot move to pending
    const c2 = await adminPost({ action: "status", id: h.body.id, status: "pending" });
    assert.equal(c2.status, 422);

    // TC-03: remains cancelled and room stays free in /api/data
    const after = (await getAdminBookings()).find((x) => x.id === h.body.id);
    assert.equal(after?.status, "cancelled");
    const dataRes = await (await fetch(`${BASE}/api/data`)).json();
    assert.equal(
      dataRes.busy.some((x) => x.room === 2 && x.start === "2027-04-18T10:00"),
      false,
    );

    // TC-11: another guest can book the same room & slot
    const nextGuest = await createHold(2, "2027-04-18", "10:00", "4h", "B10-NEXT");
    assert.equal(nextGuest.status, 201);
  });

  // BUG-010 TC-04, TC-05, TC-06, TC-08: completed booking (even after deleteDocs) can still be restored
  await runCase("BUG010 TC-04/05/06/08 completed booking + deleteDocs remains restorable", async () => {
    const h = await createHold(3, "2027-04-19", "10:00", "4h", "B10-COMP");
    assert.equal(h.status, 201);
    const up = await uploadDocs(h.body.id, h.body.token, "B10-COMP");
    assert.equal(up.status, 201);
    assert.equal((await adminPost({ action: "status", id: h.body.id, status: "confirmed" })).status, 200);
    // Delete R2 docs as admin
    assert.equal((await adminPost({ action: "deleteDocs", id: h.body.id })).status, 200);
    // Cancel then restore -> must still succeed because completed
    assert.equal((await adminPost({ action: "status", id: h.body.id, status: "cancelled" })).status, 200);
    const rec = (await getAdminBookings()).find((x) => x.id === h.body.id);
    assert.equal(rec?.data?.hasDocuments, false);
    assert.equal(rec?.data?.isIncompleteHold, false);
    const restore = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(restore.status, 200);
  });

  // BUG-010 TC-07: completed confirmed->cancelled cannot restore into active hold (409)
  await runCase("BUG010 TC-07 completed cancelled cannot restore into active hold", async () => {
    const a = await createHold(4, "2027-04-20", "10:00", "4h", "B10-TC07-A");
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "B10-TC07-A")).status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "confirmed" })).status, 200);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);
    const b = await createHold(4, "2027-04-20", "10:00", "4h", "B10-TC07-B");
    assert.equal(b.status, 201);
    const res = await adminPost({ action: "status", id: a.body.id, status: "confirmed" });
    assert.equal(res.status, 409);
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // BUG-010 TC-09: standalone service booking (room: null) unaffected
  await runCase("BUG010 TC-09 standalone service booking unaffected", async () => {
    const svcRes = await fetch(`${BASE}/api/booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        room: null,
        date: "2027-04-21",
        time: "18:00",
        guests: 6,
        name: "TEST-QA07 Service",
        phone: "0900000007",
        note: "TEST-QA07 BBQ",
        extras: { bbq: 1 },
      }),
    });
    const svc = await svcRes.json();
    assert.equal(svcRes.status, 201);
    createdIds.push(svc.id);
    assert.equal((await adminPost({ action: "status", id: svc.id, status: "cancelled" })).status, 200);
    const row = (await getAdminBookings()).find((x) => x.id === svc.id);
    assert.equal(row?.data?.isIncompleteHold, false);
    assert.equal((await adminPost({ action: "status", id: svc.id, status: "confirmed" })).status, 200);
  });

  // TECH-002: completedBookingSql & isCompletedRoomBooking strictly reject malformed completion metadata
  await runCase("TECH-002 strict completion validation rejects malformed metadata", async () => {
    const h = await createHold(4, "2027-04-22", "10:00", "4h", "TECH02-BAD");
    assert.equal(h.status, 201);
    const up = await uploadDocs(h.body.id, h.body.token, "TECH02-BAD");
    assert.equal(up.status, 201);
    assert.equal((await adminPost({ action: "status", id: h.body.id, status: "cancelled" })).status, 200);

    // Non-hex 64-char completionTokenHash must be rejected (422)
    d1Sql(
      `UPDATE bookings SET data=json_set(data,'$.completionTokenHash','${"z".repeat(64)}') WHERE id='${h.body.id}';`,
    );
    const badHex = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(badHex.status, 422);

    // Short completionTokenHash must be rejected (422)
    d1Sql(
      `UPDATE bookings SET data=json_set(data,'$.completionTokenHash','abcd') WHERE id='${h.body.id}';`,
    );
    const shortHash = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(shortHash.status, 422);

    // Empty submittedAt must be rejected (422)
    d1Sql(
      `UPDATE bookings SET data=json_set(data,'$.completionTokenHash','${"a".repeat(64)}','$.submittedAt','') WHERE id='${h.body.id}';`,
    );
    const emptySub = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(emptySub.status, 422);

    // Lingering holdTokenHash must be rejected (422)
    d1Sql(
      `UPDATE bookings SET data=json_set(data,'$.submittedAt','2026-12-25T09:00:00.000Z','$.holdTokenHash','${"b".repeat(64)}') WHERE id='${h.body.id}';`,
    );
    const lingeringHold = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(lingeringHold.status, 422);

    // Valid completion metadata restores cleanly (200)
    d1Sql(
      `UPDATE bookings SET data=json_remove(data,'$.holdTokenHash') WHERE id='${h.body.id}';`,
    );
    const validRestore = await adminPost({ action: "status", id: h.body.id, status: "confirmed" });
    assert.equal(validRestore.status, 200);
    await adminPost({ action: "deleteDocs", id: h.body.id });
  });

  // T12B-01: 60-min turnover buffer across 8h, overnight, and daynight (including Room 09)
  await runCase("T12B-01 60-min buffer enforced across 8h, overnight, and daynight combos", async () => {
    // 8h combo: 08:00-16:00 -> cleaning 16:00-17:00
    assert.equal((await createHold(2, "2027-06-01", "08:00", "8h", "T12B-8h")).status, 201);
    assert.equal((await createHold(2, "2027-06-01", "16:30", "4h", "T12B-8h-bad")).status, 409);
    assert.equal((await createHold(2, "2027-06-01", "17:00", "4h", "T12B-8h-ok")).status, 201);

    // Overnight combo: 2027-06-02 21:00 -> 2027-06-03 11:00 (cleaning 11:00-12:00)
    assert.equal((await createHold(3, "2027-06-02", "21:00", "overnight", "T12B-OV")).status, 201);
    assert.equal((await createHold(3, "2027-06-02", "16:30", "4h", "T12B-OV-before-bad")).status, 409); // ends 20:30 (<60m before 21:00)
    assert.equal((await createHold(3, "2027-06-02", "16:00", "4h", "T12B-OV-before-ok")).status, 201); // ends 20:00 (60m before 21:00)
    assert.equal((await createHold(3, "2027-06-03", "11:30", "4h", "T12B-OV-after-bad")).status, 409);
    assert.equal((await createHold(3, "2027-06-03", "12:00", "4h", "T12B-OV-after-ok")).status, 201);

    // Daynight combo on Room 1: 2027-06-05 14:00 -> 2027-06-06 11:00 (cleaning 11:00-12:00)
    assert.equal((await createHold(1, "2027-06-05", "14:00", "daynight", "T12B-DN")).status, 201);
    assert.equal((await createHold(1, "2027-06-05", "09:30", "4h", "T12B-DN-before-bad")).status, 409); // ends 13:30
    assert.equal((await createHold(1, "2027-06-05", "09:00", "4h", "T12B-DN-before-ok")).status, 201); // ends 13:00
    assert.equal((await createHold(1, "2027-06-06", "11:00", "4h", "T12B-DN-after-bad")).status, 409);
    assert.equal((await createHold(1, "2027-06-06", "12:00", "4h", "T12B-DN-after-ok")).status, 201);

    // Room 09 consecutive daynight stays (11:00 checkout -> 14:00 checkin = 180m >= 60m -> allowed)
    assert.equal((await createHold(9, "2027-06-07", "14:00", "daynight", "T12B-R9-D1")).status, 201);
    assert.equal((await createHold(9, "2027-06-08", "14:00", "daynight", "T12B-R9-D2")).status, 201);
  });

  // T12B-02: Cross-year (2027-12-31 -> 2028-01-01) & Leap-year (2028-02-28 -> 2028-02-29) turnover buffer
  await runCase("T12B-02 cross-year and leap-year boundary turnover buffer", async () => {
    // 2027-12-31 19:30 (4h) -> ends 2027-12-31T23:30 -> buffered end 2028-01-01T00:30
    assert.equal((await createHold(4, "2027-12-31", "19:30", "4h", "T12B-NYE")).status, 201);
    assert.equal((await createHold(4, "2028-01-01", "00:00", "4h", "T12B-NYD-00")).status, 409);
    assert.equal((await createHold(4, "2028-01-01", "00:29", "4h", "T12B-NYD-29")).status, 409);
    assert.equal((await createHold(4, "2028-01-01", "00:30", "4h", "T12B-NYD-30")).status, 201);

    // 2028 is a leap year: 2028-02-28 19:30 (4h) -> ends 2028-02-28T23:30 -> buffered end 2028-02-29T00:30
    assert.equal((await createHold(4, "2028-02-28", "19:30", "4h", "T12B-LEAP-EVE")).status, 201);
    assert.equal((await createHold(4, "2028-02-29", "00:15", "4h", "T12B-LEAP-15")).status, 409);
    assert.equal((await createHold(4, "2028-02-29", "00:30", "4h", "T12B-LEAP-30")).status, 201);
  });

  // T12B-03: Admin restore (cancelled -> confirmed/pending) enforces 60-min turnover buffer
  await runCase("T12B-03 admin restore enforces 60-min turnover buffer", async () => {
    const a = await createHold(5, "2027-06-10", "08:00", "4h", "T12B-ADM-A"); // 08:00-12:00
    assert.equal(a.status, 201);
    assert.equal((await uploadDocs(a.body.id, a.body.token, "T12B-ADM-A")).status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "cancelled" })).status, 200);

    // Guest B holds 12:30-16:30 (only 30m after A's 12:00 checkout)
    const b = await createHold(5, "2027-06-10", "12:30", "4h", "T12B-ADM-B");
    assert.equal(b.status, 201);

    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "confirmed" })).status, 409);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "pending" })).status, 409);

    // Release B and book C at 13:00-17:00 (exact 60m after A) -> A can now be restored!
    const relB = await fetch(`${BASE}/api/booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "release", id: b.body.id, token: b.body.token }),
    });
    assert.equal(relB.status, 200);
    const c = await createHold(5, "2027-06-10", "13:00", "4h", "T12B-ADM-C");
    assert.equal(c.status, 201);
    assert.equal((await adminPost({ action: "status", id: a.body.id, status: "confirmed" })).status, 200);
    await adminPost({ action: "deleteDocs", id: a.body.id });
  });

  // T12B-04 & T12B-05: Manual block uses exact window (no extra buffer) & /api/data tags kind
  await runCase("T12B-04/05 manual block exact window & /api/data kind tagging", async () => {
    const a = await createHold(6, "2027-06-12", "08:00", "4h", "T12B-BLK-A"); // 08:00-12:00
    assert.equal(a.status, 201);
    // Admin can lock room immediately at 12:00-15:00 for maintenance right after 12:00 checkout
    const blk = [
      ...originalBlocks,
      { id: "qa12b-block-exact", room: 6, start: "2027-06-12T12:00", end: "2027-06-12T15:00", note: "TEST-12B" },
    ];
    assert.equal((await adminPost({ action: "blocks", blocks: blk })).status, 200);
    // Guest cannot overlap block (14:30-18:30 -> 409), CAN start right when block ends at 15:00 -> 201
    assert.equal((await createHold(6, "2027-06-12", "14:30", "4h", "T12B-BLK-BAD")).status, 409);
    assert.equal((await createHold(6, "2027-06-12", "15:00", "4h", "T12B-BLK-OK")).status, 201);

    const dataRes = await (await fetch(`${BASE}/api/data`)).json();
    const hasBookingKind = dataRes.busy.some((x) => x.room === 6 && x.start === "2027-06-12T08:00" && x.kind === "booking");
    const hasBlockKind = dataRes.busy.some((x) => x.room === 6 && x.start === "2027-06-12T12:00" && x.kind === "block");
    assert.equal(hasBookingKind, true);
    assert.equal(hasBlockKind, true);

    assert.equal((await adminPost({ action: "blocks", blocks: originalBlocks })).status, 200);
  });

  console.log("ALL_REGRESSION_TESTS_PASSED");
} finally {
  if (adminCookie && originalBlocks.length) {
    try {
      await adminPost({ action: "blocks", blocks: originalBlocks });
    } catch {}
  }
  if (createdIds.length) {
    const idList = createdIds.map((id) => `'${id}'`).join(",");
    d1Sql(`DELETE FROM bookings WHERE id IN (${idList});`);
    console.log(`CLEANED_TEST_BOOKINGS=${createdIds.length}`);
  }
}
