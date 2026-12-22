import crypto from "crypto";
import express from "express";
import { autoUpdateMeetingStatuses } from "../../utils/meetingStatusHelper.mjs";
import { ensureAllPastMonthlyBadgesAwarded, runDailyCelebrationsPush } from "../../utils/cronJobs.mjs";
import { getIstParts } from "../../utils/httpHelpers.mjs";

const router = express.Router();

function isValidCronRequest(req) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const authHeader = req.headers.authorization || "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

router.get("/daily", async (req, res) => {
  if (!process.env.CRON_SECRET?.trim()) {
    return res.status(503).json({ error: "CRON_SECRET is not configured" });
  }
  if (!isValidCronRequest(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const results = {};
  const istNow = getIstParts(new Date());

  try {
    results.meetings = await autoUpdateMeetingStatuses();
  } catch (err) {
    results.meetings = { error: err.message };
  }

  try {
    results.celebrations = await runDailyCelebrationsPush();
  } catch (err) {
    results.celebrations = { error: err.message };
  }

  if (istNow && istNow.day === 1) {
    try {
      results.badges = await ensureAllPastMonthlyBadgesAwarded();
    } catch (err) {
      results.badges = { error: err.message };
    }
  } else {
    results.badges = { skipped: true, reason: "Runs on 1st of month (IST)" };
  }

  return res.status(200).json({ ok: true, istDate: istNow, results });
});

export default router;
