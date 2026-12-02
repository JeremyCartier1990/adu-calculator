import assert from "node:assert/strict";
import test from "node:test";
import { isUnlimitedPhone, maskPhone, normalizePhone, phoneMatchKey } from "./phone";
import {
  decideReportWindow,
  isPhoneOnlyUniqueDefinition,
  rateLimitLog,
  reportLimitMessage,
  REPORT_WINDOW_MS,
} from "./report-limit";

const LIMITED = "+13105550199";
const ALLOWED = "+13105550100";
const ALLOWLIST = "(310) 555-0100, not-a-phone, 123";
const CREATED = "2026-12-01T18:00:00.000Z";

test("phone numbers are normalized to E.164 and digits before they are compared", () => {
  const formats = ["(310) 555-0100", "3105550100", "1-310-555-0100", "+1 310 555 0100", "310.555.0100", "+13105550100"];
  for (const format of formats) {
    assert.equal(normalizePhone(format), "+13105550100");
    assert.equal(phoneMatchKey(format), "3105550100");
  }
  assert.equal(phoneMatchKey(LIMITED), "3105550199");
  assert.notEqual(phoneMatchKey(ALLOWED), phoneMatchKey(LIMITED));
  assert.equal(normalizePhone("555-0100"), null);
  assert.equal(phoneMatchKey("call me"), null);
  assert.equal(isUnlimitedPhone("310.555.0100", ALLOWLIST), true);
  assert.equal(isUnlimitedPhone("+1 (310) 555-0199", ALLOWLIST), false);
  assert.equal(isUnlimitedPhone(ALLOWED, ""), false);
  assert.equal(isUnlimitedPhone(ALLOWED, ",,,"), false);
});

test("an allowlisted phone is unlimited in every common format", () => {
  const submitted = ["+13105550100", "3105550100", "1 310 555 0100", "(310) 555-0100"];
  const lists = ["+1 (310) 555-0100", "3105550100", "13105550100", "+13105550100"];
  const now = new Date(Date.parse(CREATED) + 60_000);
  for (const phone of submitted) {
    for (const allowlist of lists) {
      const decision = decideReportWindow({
        phone,
        now,
        existingCreatedAt: CREATED,
        reopenExisting: true,
        allowlist,
      });
      assert.deepEqual(decision, { action: "create", reason: "unlimited" });
    }
  }
});

test("any other phone is blocked inside the rolling 24 hours", () => {
  const now = new Date(Date.parse(CREATED) + 23 * 60 * 60 * 1000);
  const decision = decideReportWindow({
    phone: "(310) 555-0199",
    now,
    existingCreatedAt: CREATED,
    reopenExisting: false,
    allowlist: ALLOWLIST,
  });
  assert.equal(decision.action, "blocked");
  if (decision.action !== "blocked") return;
  assert.equal(decision.retryAt, new Date(Date.parse(CREATED) + REPORT_WINDOW_MS).toISOString());
  assert.equal(decision.retryAfterSeconds, 60 * 60);

  const message = reportLimitMessage(decision.retryAt);
  assert.match(message, /last 24 hours/);
  assert.match(message, /after /);
  assert.equal(message.includes("3105550199"), false);

  const logged = JSON.stringify(rateLimitLog("+13105550199", decision, "report-id"));
  assert.match(logged, /"outcome":"blocked"/);
  assert.match(logged, /"phone":"\*\*\*0199"/);
  assert.equal(logged.includes("3105550199"), false);
  assert.equal(logged.includes("+13105550199"), false);
});

test("the same phone is allowed again once 24 hours have passed", () => {
  const createdMs = Date.parse(CREATED);
  const elapsed = decideReportWindow({
    phone: LIMITED,
    now: new Date(createdMs + REPORT_WINDOW_MS),
    existingCreatedAt: CREATED,
    reopenExisting: true,
    allowlist: "",
  });
  assert.deepEqual(elapsed, { action: "create", reason: "window_elapsed" });

  const later = decideReportWindow({
    phone: "310-555-0199",
    now: new Date(createdMs + REPORT_WINDOW_MS + 1),
    existingCreatedAt: CREATED,
    reopenExisting: false,
    allowlist: "",
  });
  assert.deepEqual(later, { action: "create", reason: "window_elapsed" });

  const stillInside = decideReportWindow({
    phone: LIMITED,
    now: new Date(createdMs + REPORT_WINDOW_MS - 1),
    existingCreatedAt: CREATED,
    reopenExisting: false,
    allowlist: "",
  });
  assert.equal(stillInside.action, "blocked");
  if (stillInside.action === "blocked") assert.equal(stillInside.retryAfterSeconds, 1);

  const first = decideReportWindow({ phone: LIMITED, existingCreatedAt: null, allowlist: "" });
  assert.deepEqual(first, { action: "create", reason: "no_report" });
});

test("a verified resubmit of the same address inside 24 hours reopens the report", () => {
  const decision = decideReportWindow({
    phone: LIMITED,
    now: new Date(Date.parse(CREATED) + 60_000),
    existingCreatedAt: CREATED,
    reopenExisting: true,
    allowlist: "",
  });
  assert.deepEqual(decision, { action: "return_existing" });
  const logged = JSON.stringify(rateLimitLog(LIMITED, decision, "report-id"));
  assert.match(logged, /"outcome":"returning"/);
  assert.match(logged, /"phone":"\*\*\*0199"/);
  assert.equal(logged.includes(LIMITED), false);
});

test("ADU_UNLIMITED_PHONES is read when no list is passed", { concurrency: false }, () => {
  const previous = process.env.ADU_UNLIMITED_PHONES;
  process.env.ADU_UNLIMITED_PHONES = " +1 310-555-0100 , 310.555.0111 ";
  try {
    assert.equal(isUnlimitedPhone("(310) 555-0100"), true);
    assert.equal(isUnlimitedPhone("3105550111"), true);
    assert.equal(isUnlimitedPhone(LIMITED), false);
    assert.equal(maskPhone("no digits"), "***");
  } finally {
    if (previous === undefined) delete process.env.ADU_UNLIMITED_PHONES;
    else process.env.ADU_UNLIMITED_PHONES = previous;
  }
});

test("only a unique constraint on phone alone is dropped", () => {
  assert.equal(isPhoneOnlyUniqueDefinition("UNIQUE (phone)"), true);
  assert.equal(isPhoneOnlyUniqueDefinition("UNIQUE (phone) DEFERRABLE"), true);
  assert.equal(
    isPhoneOnlyUniqueDefinition("CREATE UNIQUE INDEX adu_reports_phone_key ON public.adu_reports USING btree (phone)"),
    true,
  );
  assert.equal(
    isPhoneOnlyUniqueDefinition(
      "CREATE UNIQUE INDEX adu_reports_phone_partial ON adu_reports USING btree (phone) WHERE (created_by <> 'team')",
    ),
    true,
  );
  assert.equal(isPhoneOnlyUniqueDefinition("UNIQUE (phone, email)"), false);
  assert.equal(isPhoneOnlyUniqueDefinition("UNIQUE (email, phone)"), false);
  assert.equal(
    isPhoneOnlyUniqueDefinition(
      "CREATE INDEX adu_reports_phone_created_at_idx ON adu_reports USING btree (phone, created_at DESC)",
    ),
    false,
  );
  assert.equal(isPhoneOnlyUniqueDefinition("PRIMARY KEY (id)"), false);
  assert.equal(isPhoneOnlyUniqueDefinition("UNIQUE (phone_verified)"), false);
});
