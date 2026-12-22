import mongoose from "mongoose";
import { Membership } from "../schemas.mjs";

const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 1000 },
  },
  { versionKey: false, collection: "counters" }
);

export const Counter = mongoose.models.Counter || mongoose.model("Counter", counterSchema);

async function computeMaxExistingIdno() {
  const rows = await Membership.find({ idno: { $exists: true, $ne: null } })
    .select("idno")
    .lean();
  let maxNum = 1000;
  for (const row of rows) {
    const match = String(row.idno || "").match(/\d+/);
    if (match) {
      const num = parseInt(match[0], 10);
      if (Number.isFinite(num) && num > maxNum) maxNum = num;
    }
  }
  return maxNum;
}

export async function getNextIdno() {
  const existing = await Counter.findById("membership_idno").lean();
  if (!existing) {
    const maxNum = await computeMaxExistingIdno();
    try {
      await Counter.create({ _id: "membership_idno", seq: maxNum });
    } catch (err) {
      if (err?.code !== 11000) throw err;
    }
  }
  const updated = await Counter.findOneAndUpdate(
    { _id: "membership_idno" },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  ).lean();
  return `SIB${updated.seq}`;
}
