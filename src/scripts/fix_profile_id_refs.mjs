import dotenv from "dotenv";
import mongoose from "mongoose";
import connectDB from "../utils/mongo_connection.mjs";
import { MemberProfile, User, Visitor, TYFTB, OneToOneMeeting } from "../schemas.mjs";

dotenv.config();

const APPLY = process.argv.includes("--apply");

async function main() {
  console.log(`Profile-ID ref audit/migration mode: ${APPLY ? "APPLY" : "DRY-RUN (pass --apply to execute)"}`);
  await connectDB();

  const [profiles, users] = await Promise.all([
    MemberProfile.find({}, "_id user_id").lean(),
    User.find({}, "_id").lean(),
  ]);

  const userIdSet = new Set(users.map((u) => String(u._id)));
  const profileToUser = new Map();
  for (const p of profiles) {
    if (p.user_id) profileToUser.set(String(p._id), p.user_id);
  }

  const targets = [
    { label: "Visitor.inviting_member_id", model: Visitor, field: "inviting_member_id" },
    { label: "TYFTB.payer_id", model: TYFTB, field: "payer_id" },
    { label: "OneToOneMeeting.member1_id", model: OneToOneMeeting, field: "member1_id" },
  ];

  for (const t of targets) {
    const docs = await t.model.find({}, `_id ${t.field}`).lean();
    let alreadyUser = 0;
    let needsFix = 0;
    let unknown = 0;
    const ops = [];

    for (const doc of docs) {
      const val = doc[t.field];
      if (!val) continue;
      const key = String(val);
      if (userIdSet.has(key)) {
        alreadyUser += 1;
      } else if (profileToUser.has(key)) {
        needsFix += 1;
        ops.push({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: { [t.field]: profileToUser.get(key) } },
          },
        });
      } else {
        unknown += 1;
      }
    }

    console.log(`${t.label}: total=${docs.length}, alreadyUserId=${alreadyUser}, profileIdNeedsFix=${needsFix}, unknown=${unknown}`);
    if (APPLY && ops.length > 0) {
      const res = await t.model.bulkWrite(ops);
      console.log(`  Updated ${res.modifiedCount} document(s) in ${t.label}`);
    }
  }
}

main()
  .catch((err) => {
    console.error("Migration error:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
