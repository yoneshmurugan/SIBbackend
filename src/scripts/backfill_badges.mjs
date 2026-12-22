import dotenv from "dotenv";
import mongoose from "mongoose";
import connectDB from "../utils/mongo_connection.mjs";
import { ensureAllPastMonthlyBadgesAwarded } from "../utils/cronJobs.mjs";

dotenv.config();

const FORCE = process.argv.includes("--force");
const DRY_RUN = process.argv.includes("--dry-run");

const run = async () => {
  if (DRY_RUN) {
    console.log("Dry-run mode: database writes skipped.");
    return;
  }
  console.log("Connecting to MongoDB...");
  await connectDB();
  console.log(`Checking and awarding any missing monthly badges (force=${FORCE})...`);
  const awarded = await ensureAllPastMonthlyBadgesAwarded(FORCE);
  const failed = awarded.filter((item) => item?.result?.error);
  if (failed.length > 0) {
    console.error("Some badge calculations failed:", failed);
    process.exitCode = 1;
  } else if (awarded.length > 0) {
    console.log("Successfully awarded badges for months:", awarded.map((a) => a.month));
  } else {
    console.log("All past completed months already have badges awarded.");
  }
};

run()
  .catch((err) => {
    console.error("Failed to backfill badges:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
