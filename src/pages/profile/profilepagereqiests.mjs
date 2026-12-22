import express from "express";
import mongoose from "mongoose";
import { MemberProfile } from "../../schemas.mjs";

const router = express.Router();

router.get("/showprofile", async (req, res) => {
  try {
    if (!req.userid) {
      return res.status(200).json({ editable: false });
    }
    const admins = (process.env.ADMIN_UIDS || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const isAdmin = admins.includes(String(req.uid || "").trim());

    const profileId = typeof req.query.profileId === "string" ? req.query.profileId.trim() : "";
    if (!profileId) {
      return res.status(200).json({ editable: true });
    }
    if (!mongoose.Types.ObjectId.isValid(profileId)) {
      return res.status(400).json({ error: "Invalid profileId", editable: false });
    }
    const profile = await MemberProfile.findById(profileId).select("user_id").lean();
    if (!profile) {
      return res.status(404).json({ error: "Profile not found", editable: false });
    }
    const editable = isAdmin || String(profile.user_id) === String(req.userid);
    return res.status(200).json({ editable });
  } catch (_err) {
    return res.status(500).json({ error: "Internal Server Error", editable: false });
  }
});

export default router;
