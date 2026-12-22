import dotenv from "dotenv";
import mongoose from "mongoose";
import connectDB from "../utils/mongo_connection.mjs";
import {
  Membership, Attendance, Meeting, Event, MemberProfile, TYFTB,
  Referral, OneToOneMeeting, Visitor, EarnedBadge, Notification,
  Coordinator, Inquiry, Chapter, Vertical, Gallery, ChapterSummary, Performance,
} from "../schemas.mjs";

dotenv.config();

const APPLY = process.argv.includes("--apply");

const INDEX_SPECS = [
  { model: Membership, name: "Membership", key: { user_id: 1 }, options: { unique: true, name: "uniq_membership_user" } },
  { model: Membership, name: "Membership", key: { chapter_id: 1, membership_status: 1 }, options: { name: "idx_membership_chapter_status" } },
  { model: Membership, name: "Membership", key: { chapter_id: 1, createdAt: -1 }, options: { name: "idx_membership_chapter_created" } },

  { model: Attendance, name: "Attendance", key: { meeting_id: 1, user_id: 1 }, options: { unique: true, name: "uniq_attendance_meeting_user" } },
  { model: Attendance, name: "Attendance", key: { user_id: 1, date: -1 }, options: { name: "idx_attendance_user_date" } },
  { model: Attendance, name: "Attendance", key: { date: 1 }, options: { name: "idx_attendance_date" } },
  { model: Attendance, name: "Attendance", key: { createdAt: 1 }, options: { name: "idx_attendance_created" } },

  { model: Meeting, name: "Meeting", key: { chapter_id: 1, meeting_status: 1, meeting_date: 1 }, options: { name: "idx_meeting_chapter_status_date" } },
  { model: Meeting, name: "Meeting", key: { chapter_id: 1, attendance_status: 1, createdAt: -1 }, options: { name: "idx_meeting_chapter_att_created" } },
  { model: Meeting, name: "Meeting", key: { meeting_status: 1, meeting_date: 1 }, options: { name: "idx_meeting_status_date" } },

  { model: Event, name: "Event", key: { chapter_id: 1, event_status: 1, event_date: 1 }, options: { name: "idx_event_chapter_status_date" } },
  { model: Event, name: "Event", key: { event_date: -1 }, options: { name: "idx_event_date_desc" } },

  { model: MemberProfile, name: "MemberProfile", key: { chapter_id: 1, createdAt: -1 }, options: { name: "idx_profile_chapter_created" } },
  { model: MemberProfile, name: "MemberProfile", key: { createdAt: -1 }, options: { name: "idx_profile_created_desc" } },
  { model: MemberProfile, name: "MemberProfile", key: { region_id: 1, chapter_id: 1 }, options: { name: "idx_profile_region_chapter" } },
  { model: MemberProfile, name: "MemberProfile", key: { display_name: 1 }, options: { name: "idx_profile_display_name" } },
  { model: MemberProfile, name: "MemberProfile", key: { vertical_ids: 1 }, options: { name: "idx_profile_vertical_ids" } },
  { model: MemberProfile, name: "MemberProfile", key: { dob: 1 }, options: { partialFilterExpression: { dob: { $type: "date" } }, name: "idx_profile_dob_partial" } },
  { model: MemberProfile, name: "MemberProfile", key: { wedding_date: 1 }, options: { partialFilterExpression: { wedding_date: { $type: "date" } }, name: "idx_profile_wedding_partial" } },

  { model: TYFTB, name: "TYFTB", key: { payer_id: 1, created_at: -1 }, options: { name: "idx_tyftb_payer_created_at" } },
  { model: TYFTB, name: "TYFTB", key: { receiver_id: 1, created_at: -1 }, options: { name: "idx_tyftb_receiver_created_at" } },
  { model: TYFTB, name: "TYFTB", key: { createdAt: -1 }, options: { name: "idx_tyftb_created_desc" } },

  { model: Referral, name: "Referral", key: { referrer_id: 1, created_at: -1 }, options: { name: "idx_referral_referrer_created_at" } },
  { model: Referral, name: "Referral", key: { referee_id: 1, created_at: -1 }, options: { name: "idx_referral_referee_created_at" } },
  { model: Referral, name: "Referral", key: { createdAt: -1 }, options: { name: "idx_referral_created_desc" } },

  { model: OneToOneMeeting, name: "OneToOneMeeting", key: { meeting_date: -1 }, options: { name: "idx_m2m_meeting_date_desc" } },
  { model: OneToOneMeeting, name: "OneToOneMeeting", key: { member1_id: 1, meeting_date: -1 }, options: { name: "idx_m2m_member1_date" } },
  { model: OneToOneMeeting, name: "OneToOneMeeting", key: { member2_id: 1, meeting_date: -1 }, options: { name: "idx_m2m_member2_date" } },
  { model: OneToOneMeeting, name: "OneToOneMeeting", key: { createdAt: 1 }, options: { name: "idx_m2m_created" } },

  { model: Visitor, name: "Visitor", key: { inviting_member_id: 1, createdAt: -1 }, options: { name: "idx_visitor_inviter_created" } },

  { model: EarnedBadge, name: "EarnedBadge", key: { user_id: 1, badge_type: 1, year: 1, month: 1 }, options: { unique: true, name: "uniq_earned_badge" } },
  { model: EarnedBadge, name: "EarnedBadge", key: { chapter_id: 1, year: 1, month: 1 }, options: { name: "idx_badge_chapter_ym" } },
  { model: EarnedBadge, name: "EarnedBadge", key: { year: 1, month: 1 }, options: { name: "idx_badge_ym" } },

  { model: Notification, name: "Notification", key: { receiver: 1, read: 1, createdAt: -1 }, options: { name: "idx_notif_receiver_read_created" } },
  { model: Notification, name: "Notification", key: { receiver: 1, createdAt: -1 }, options: { name: "idx_notif_receiver_created" } },

  { model: Coordinator, name: "Coordinator", key: { chapter_id: 1, role: 1 }, options: { unique: true, name: "uniq_coordinator_chapter_role" } },

  { model: Inquiry, name: "Inquiry", key: { status: 1, createdAt: -1 }, options: { name: "idx_inquiry_status_created" } },
  { model: Inquiry, name: "Inquiry", key: { createdAt: -1 }, options: { name: "idx_inquiry_created_desc" } },

  { model: Chapter, name: "Chapter", key: { chapter_code: 1 }, options: { unique: true, name: "uniq_chapter_code" } },
  { model: Chapter, name: "Chapter", key: { chapter_name: 1 }, options: { name: "idx_chapter_name" } },
  { model: Chapter, name: "Chapter", key: { region_id: 1 }, options: { name: "idx_chapter_region" } },
  { model: Chapter, name: "Chapter", key: { chapter_status: 1 }, options: { name: "idx_chapter_status" } },

  { model: Vertical, name: "Vertical", key: { vertical_name: 1 }, options: { name: "idx_vertical_name" } },

  { model: Gallery, name: "Gallery", key: { date: -1 }, options: { name: "idx_gallery_date_desc" } },

  { model: ChapterSummary, name: "ChapterSummary", key: { chapter_id: 1, period_year: -1, period_month: -1 }, options: { name: "idx_summary_chapter_period" } },
  { model: Performance, name: "Performance", key: { createdAt: -1 }, options: { name: "idx_performance_created_desc" } },
];

async function findDuplicates(model, groupKey) {
  const rows = await model.aggregate([
    { $group: { _id: groupKey, count: { $sum: 1 }, ids: { $push: "$_id" } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: 20 },
  ]);
  return rows;
}

async function main() {
  console.log(`Index migration mode: ${APPLY ? "APPLY" : "DRY-RUN (pass --apply to execute)"}`);
  await connectDB();

  const uniqueChecks = [
    { label: "Membership.user_id", model: Membership, key: "$user_id" },
    { label: "Attendance.{meeting_id,user_id}", model: Attendance, key: { meeting_id: "$meeting_id", user_id: "$user_id" } },
    { label: "EarnedBadge.{user_id,badge_type,year,month}", model: EarnedBadge, key: { user_id: "$user_id", badge_type: "$badge_type", year: "$year", month: "$month" } },
    { label: "Coordinator.{chapter_id,role}", model: Coordinator, key: { chapter_id: "$chapter_id", role: "$role" } },
    { label: "Chapter.chapter_code", model: Chapter, key: "$chapter_code" },
  ];

  let hasDuplicates = false;
  for (const check of uniqueChecks) {
    const dups = await findDuplicates(check.model, check.key);
    if (dups.length > 0) {
      hasDuplicates = true;
      console.warn(`DUPLICATES FOUND in ${check.label}: ${dups.length} group(s) — deduplicate before applying unique index!`);
    } else {
      console.log(`OK (no duplicates): ${check.label}`);
    }
  }

  const tyftbIndexes = await TYFTB.collection.indexes();
  const deadIdx = tyftbIndexes.find((i) => i.key && i.key.date_closed !== undefined);
  if (deadIdx) {
    console.log(`${APPLY ? "Dropping" : "Would drop"} dead index on TYFTB: ${deadIdx.name}`);
    if (APPLY) {
      await TYFTB.collection.dropIndex(deadIdx.name);
    }
  }

  for (const spec of INDEX_SPECS) {
    if (!APPLY) {
      console.log(`Would create ${spec.name}.${spec.options.name}: ${JSON.stringify(spec.key)} ${spec.options.unique ? "(unique)" : ""}`);
      continue;
    }
    try {
      await spec.model.collection.createIndex(spec.key, spec.options);
      console.log(`Created ${spec.name}.${spec.options.name}`);
    } catch (err) {
      console.error(`Failed ${spec.name}.${spec.options.name}: ${err.message}`);
      process.exitCode = 1;
    }
  }

  if (!APPLY && hasDuplicates) {
    console.warn("Resolve duplicate groups above before running with --apply.");
  }
}

main()
  .catch((err) => {
    console.error("Index migration error:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
