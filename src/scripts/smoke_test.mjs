import assert from "node:assert/strict";
import {
  escapeRegex,
  cleanSearchString,
  toSafeNumber,
  getIstParts,
  subtractMonthsClamped,
  parseTimeToMinutes,
  createRateLimiter,
} from "../utils/httpHelpers.mjs";
import { getMeetingTimeBounds } from "../utils/meetingStatusHelper.mjs";
import { formatDate } from "../utils/dateformatter.mjs";
import { getAnnouncementTemplate, getWelcomeEmailTemplate, getPasswordResetTemplate } from "../pages/Auth/emailTemplates.mjs";

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

check("escapeRegex neutralizes metacharacters", () => {
  assert.equal(escapeRegex("a+b*(c)?$^"), "a\\+b\\*\\(c\\)\\?\\$\\^");
});

check("cleanSearchString enforces type and maxLen", () => {
  assert.equal(cleanSearchString({ $ne: "" }), "");
  assert.equal(cleanSearchString("  " + "x".repeat(100), 64).length, 64);
});

check("toSafeNumber handles Decimal128-like, strings, NaN", () => {
  assert.equal(toSafeNumber({ $numberDecimal: "12345.50" }), 12345.5);
  assert.equal(toSafeNumber({ toString: () => "99.25" }), 99.25);
  assert.equal(toSafeNumber(undefined), 0);
  assert.equal(toSafeNumber("abc"), 0);
});

check("subtractMonthsClamped prevents Mar 31 -> Mar 3 rollover", () => {
  const mar31 = new Date("2026-03-31T00:00:00.000Z");
  const prev = subtractMonthsClamped(mar31, 1);
  assert.equal(prev.toISOString().slice(0, 10), "2026-02-28");
});

check("parseTimeToMinutes handles AM/PM, 24h, and rejects invalid times", () => {
  assert.equal(parseTimeToMinutes("7:00 AM"), 420);
  assert.equal(parseTimeToMinutes("10:00 AM"), 600);
  assert.equal(parseTimeToMinutes("12:00 AM"), 0);
  assert.equal(parseTimeToMinutes("12:30 PM"), 750);
  assert.equal(parseTimeToMinutes("23:59"), 1439);
  assert.equal(parseTimeToMinutes("25:00"), null);
  assert.equal(parseTimeToMinutes("13:00 PM"), null);
  assert.equal(parseTimeToMinutes("7:99 AM"), null);
});

check("getIstParts shifts UTC by +5:30", () => {
  const parts = getIstParts(new Date("2026-12-22T20:00:00.000Z"));
  assert.equal(parts.year, 2026);
  assert.equal(parts.month1, 12);
  assert.equal(parts.day, 23);
  assert.equal(parts.hours, 1);
  assert.equal(parts.minutes, 30);
});

check("getMeetingTimeBounds returns null on invalid meeting_time", () => {
  assert.equal(getMeetingTimeBounds({ meeting_date: "2026-12-25", meeting_time: "99:99 AM" }), null);
  const ok = getMeetingTimeBounds({ meeting_date: "2026-12-25", meeting_time: "7:00 AM", duration: 120 });
  assert.ok(ok && ok.endTime - ok.startTime === 120 * 60 * 1000);
});

check("formatDate guards Invalid Date and formats IST", () => {
  assert.equal(formatDate("not-a-date"), "");
  assert.equal(formatDate("2026-12-22T20:00:00.000Z"), "23rd Dec 2026");
});

check("createRateLimiter allows within limit and blocks with 429", () => {
  const lim = createRateLimiter({ windowMs: 60_000, max: 2, keyPrefix: "t" });
  const makeRes = () => ({
    headers: {},
    statusCode: 200,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  });
  let nextCount = 0;
  lim({ ip: "1.2.3.4", headers: {} }, makeRes(), () => { nextCount += 1; });
  lim({ ip: "1.2.3.4", headers: {} }, makeRes(), () => { nextCount += 1; });
  const r3 = makeRes();
  lim({ ip: "1.2.3.4", headers: {} }, r3, () => { nextCount += 1; });
  assert.equal(nextCount, 2);
  assert.equal(r3.statusCode, 429);
});

check("emailTemplates escape HTML and sanitize href", () => {
  const ann = getAnnouncementTemplate("<script>x</script>", "line1\n<img onerror=1>");
  assert.ok(!ann.includes("<script>") && !ann.includes("<img onerror=1>") && ann.includes("&lt;img onerror=1&gt;") && ann.includes("line1<br/>"));
  assert.ok(!ann.includes("${"));
  const wel = getWelcomeEmailTemplate("a<b>@x.com", "p<w>d");
  assert.ok(!wel.includes("<b>") && wel.includes("a&lt;b&gt;@x.com"));
  const rst = getPasswordResetTemplate("javascript:alert(1)");
  assert.ok(rst.includes('href="#"'));
});

console.log(`ALL ${passed} SMOKE TESTS PASSED`);
