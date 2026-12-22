import admin from "./pages/Auth/firebase.mjs";
import mongoose from 'mongoose';
import { validationResult } from 'express-validator';
import { Chapter, Membership, Referral, MemberProfile, User, Vertical } from "./schemas.mjs";

const AUTH_CACHE_TTL_MS = 60_000;
const AUTH_CACHE_MAX_SIZE = 500;
const authCache = new Map();

const getCachedAuth = (uid) => {
  const entry = authCache.get(uid);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    authCache.delete(uid);
    return null;
  }
  authCache.delete(uid);
  authCache.set(uid, entry);
  return entry;
};

const setCachedAuth = (uid, value) => {
  const now = Date.now();
  if (authCache.has(uid)) {
    authCache.delete(uid);
  } else if (authCache.size >= AUTH_CACHE_MAX_SIZE) {
    for (const [key, entry] of authCache) {
      if (now > entry.expiresAt) {
        authCache.delete(key);
      }
    }
    if (authCache.size >= AUTH_CACHE_MAX_SIZE) {
      const oldestKey = authCache.keys().next().value;
      if (oldestKey !== undefined) {
        authCache.delete(oldestKey);
      }
    }
  }
  authCache.set(uid, { ...value, expiresAt: now + AUTH_CACHE_TTL_MS });
};

const OBJECT_ID_HEX_REGEX = /^[a-fA-F0-9]{24}$/;

export const authenticateCookie = async (req, res, next) => {
  let sessionCookie = req.cookies?.session;

  if (!sessionCookie && req.headers?.authorization?.startsWith('Bearer ')) {
    sessionCookie = req.headers.authorization.split('Bearer ')[1]?.trim();
  }

  if (typeof sessionCookie === 'string') {
    sessionCookie = sessionCookie.trim();
  }

  if (!sessionCookie) {
    return res.status(401).json({ message: "Unauthorized", error: "Authentication required" });
  }

  let decodedClaims;
  try {
    decodedClaims = await admin.auth().verifySessionCookie(sessionCookie, false);
  } catch (err) {
    const errorMsg = process.env.NODE_ENV === 'production'
      ? "Invalid or expired session"
      : (err.message || err);
    return res.status(401).json({ message: "Unauthorized", error: errorMsg });
  }

  try {
    req.user = decodedClaims;
    req.uid = decodedClaims.uid;
    if (!req.uid) {
      return res.status(400).json({ error: "Missing user id." });
    }

    const cached = getCachedAuth(req.uid);
    if (cached) {
      if (!cached.statusOk) {
        return res.status(403).json({ error: cached.error || "Account or membership is inactive." });
      }
      req.userid = cached.userid;
      req.memberid = cached.memberid;
      req.chapter = cached.chapter ? { ...cached.chapter } : cached.chapter;
      return next();
    }

    const userObj = await User.findOne({ user_id: req.uid }).select('_id status').lean();
    if (!userObj) {
      return res.status(404).json({ error: "User not found with UID" });
    }
    if (userObj.status === false) {
      setCachedAuth(req.uid, {
        userid: userObj._id,
        memberid: null,
        chapter: null,
        statusOk: false,
        error: "Account is inactive."
      });
      return res.status(403).json({ error: "Account is inactive." });
    }
    req.userid = userObj._id;

    const membership = await Membership.findOne({ user_id: userObj._id }).select('_id chapter_id membership_status').lean();
    if (!membership || !membership.chapter_id) {
      return res.status(404).json({ error: "Membership or chapter not found." });
    }
    if (membership.membership_status === false) {
      setCachedAuth(req.uid, {
        userid: userObj._id,
        memberid: membership._id,
        chapter: null,
        statusOk: false,
        error: "Membership is inactive."
      });
      return res.status(403).json({ error: "Membership is inactive." });
    }
    req.memberid = membership._id;

    const chapter = await Chapter.findById(membership.chapter_id).lean();
    if (!chapter) {
      return res.status(404).json({ error: "Chapter not found." });
    }
    req.chapter = { ...chapter };

    setCachedAuth(req.uid, {
      userid: userObj._id,
      memberid: membership._id,
      chapter,
      statusOk: true
    });
    next();
  } catch (err) {
    const errorMsg = process.env.NODE_ENV === 'production'
      ? "Internal Server Error"
      : (err.message || err);
    return res.status(500).json({ error: errorMsg });
  }
};

export const requireAdmin = async (req, res, next) => {
  try {
    let uid = req.uid;

    if (!uid) {
      let sessionCookie = req.cookies?.session;
      if (!sessionCookie && req.headers?.authorization?.startsWith('Bearer ')) {
        sessionCookie = req.headers.authorization.split('Bearer ')[1]?.trim();
      }

      if (typeof sessionCookie === 'string') {
        sessionCookie = sessionCookie.trim();
      }

      if (!sessionCookie) {
        return res.status(401).json({ message: "Unauthorized", error: "Authentication required" });
      }

      try {
        const decodedClaims = await admin.auth().verifySessionCookie(sessionCookie, true);
        req.user = decodedClaims;
        req.uid = decodedClaims.uid;
        uid = decodedClaims.uid;
      } catch (err) {
        const errorMsg = process.env.NODE_ENV === 'production'
          ? "Invalid or expired session"
          : (err.message || "Invalid or expired session");
        return res.status(401).json({ message: "Unauthorized", error: errorMsg });
      }
    }

    if (!uid) {
      return res.status(401).json({ message: "Unauthorized", error: "Missing user id." });
    }

    const admins = (process.env.ADMIN_UIDS || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);

    if (!admins.includes(String(uid).trim())) {
      return res.status(403).json({ error: "Forbidden: Admin access required" });
    }

    next();
  } catch (err) {
    return res.status(500).json({ error: err.message || "Internal Server Error" });
  }
};

export function handleValidationErrors(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ errors: errors.array() });
  }
  next();
}

export async function mapNamesToIds(req, res, next) {
  try {
    if (typeof req.body.receiver === 'string' && req.body.receiver.trim()) {
      let user = null;
      const cleanReceiver = req.body.receiver.trim();
      if (mongoose.Types.ObjectId.isValid(cleanReceiver)) {
        user = await User.findById(cleanReceiver).select('_id');
      }
      if (!user) {
        const escaped = cleanReceiver.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        user = await User.findOne({ username: { $regex: new RegExp(`^${escaped}$`, 'i') } }).select('_id');
      }
      if (!user) {
        const escaped = cleanReceiver.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const profile = await MemberProfile.findOne({ display_name: { $regex: new RegExp(`^${escaped}$`, 'i') } }).select('user_id');
        if (profile && profile.user_id) {
          user = await User.findById(profile.user_id).select('_id');
        }
      }
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'receiver', msg: 'User not found by username, id, or display name' }]
        });
      }
      req.body.receiver = user._id;
    }

    if (typeof req.body.sender === 'string' && req.body.sender.trim()) {
      let user = null;
      const cleanSender = req.body.sender.trim();
      if (mongoose.Types.ObjectId.isValid(cleanSender)) {
        user = await User.findById(cleanSender).select('_id');
      }
      if (!user) {
        const escaped = cleanSender.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        user = await User.findOne({ username: { $regex: new RegExp(`^${escaped}$`, 'i') } }).select('_id');
      }
      if (!user) {
        const escaped = cleanSender.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const profile = await MemberProfile.findOne({ display_name: { $regex: new RegExp(`^${escaped}$`, 'i') } }).select('user_id');
        if (profile && profile.user_id) {
          user = await User.findById(profile.user_id).select('_id');
        }
      }
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'sender', msg: 'User not found by username, id, or display name' }]
        });
      }
      req.body.sender = user._id;
    }
    if (typeof req.body.username === 'string' && req.body.username.trim()) {
      const cleanUser = req.body.username.trim();
      const escaped = cleanUser.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const user = await User.findOne({ username: { $regex: new RegExp(`^\\s*${escaped}\\s*$`, 'i') } }).select('_id');
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'username', msg: 'User not found by username' }]
        });
      }
      req.body.user_id = user._id;
      delete req.body.username;
    }
    if (typeof req.body.vertical_name === 'string' && req.body.vertical_name.trim()) {
      const vertical = await Vertical.findOne({ vertical_name: req.body.vertical_name }).select('_id');
      if (!vertical) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'vertical_name', msg: 'Vertical not found by name' }]
        });
      }
      req.body.vertical_id = vertical._id;
      delete req.body.vertical_name;
    }
    if (typeof req.body.chapter_name === 'string' && req.body.chapter_name.trim()) {
      const chapter = await Chapter.findOne({ chapter_name: req.body.chapter_name }).select('_id');
      if (!chapter) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'chapter_name', msg: 'Chapter not found by name' }]
        });
      }
      req.body.chapter_id = chapter._id;
    }
    if (typeof req.body.member1_name === 'string' && req.body.member1_name.trim()) {
      const member1 = await MemberProfile.findOne({ display_name: req.body.member1_name }).select('_id');
      if (!member1) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'member1_name', msg: 'Member 1 not found by display name' }]
        });
      }
      req.body.member1_id = member1._id;
      delete req.body.member1_name;
    }
    if (typeof req.body.member2_name === 'string' && req.body.member2_name.trim()) {
      const member2 = await User.findOne({ username: req.body.member2_name }).select('_id');
      if (!member2) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'member2_name', msg: 'Member 2 not found by display name' }]
        });
      }
      req.body.member2_id = member2._id;
      delete req.body.member2_name;
    }
    if (typeof req.body.created_by_username === 'string' && req.body.created_by_username.trim()) {
      const user = await User.findOne({ username: req.body.created_by_username }).select('_id');
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'created_by_username', msg: 'User not found by username' }]
        });
      }
      req.body.created_by = user._id;
      delete req.body.created_by_username;
    }
    if (typeof req.body.referrer_username === 'string' && req.body.referrer_username.trim()) {
      const user = await User.findOne({ username: req.body.referrer_username }).select('_id');
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'referrer_username', msg: 'Referrer user not found by username' }]
        });
      }
      req.body.referrer_id = user._id;
      delete req.body.referrer_username;
    }
    if (typeof req.body.referee_username === 'string' && req.body.referee_username.trim()) {
      const user = await User.findOne({ username: req.body.referee_username }).select('_id');
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'referee_username', msg: 'Referee user not found by username' }]
        });
      }
      req.body.referee_id = user._id;
      delete req.body.referee_username;
    }
    if (typeof req.body.member_username === 'string' && req.body.member_username.trim()) {
      const user = await User.findOne({ username: req.body.member_username }).select('_id');
      if (!user) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'username', msg: 'User not found by username' }]
        });
      }
      req.body.member_user_id = user._id;
      delete req.body.member_username;
    }
    if (typeof req.body.inviting_member_display_name === 'string' && req.body.inviting_member_display_name.trim()) {
      const member = await MemberProfile.findOne({ display_name: req.body.inviting_member_display_name }).select('_id');
      if (!member) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'inviting_member_display_name', msg: 'Inviting member not found by display name' }]
        });
      }
      req.body.inviting_member_id = member._id;
      delete req.body.inviting_member_display_name;
    }
    if (typeof req.body.referral_code === 'string' && req.body.referral_code.trim()) {
      const referral = await Referral.findOne({ referral_code: req.body.referral_code }).select('_id');
      if (!referral) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'referral_code', msg: 'Referral not found by code' }]
        });
      }
      req.body.referral_id = referral._id;
      delete req.body.referral_code;
    }
    if (typeof req.body.payer_displayname === 'string' && req.body.payer_displayname.trim()) {
      const payer = await MemberProfile.findOne({ display_name: req.body.payer_displayname }).select('_id');
      if (!payer) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'payer_displayname', msg: 'Payer profile not found by display name' }]
        });
      }
      req.body.payer_id = payer._id;
      delete req.body.payer_displayname;
    }
    if (typeof req.body.receiver_displayname === 'string' && req.body.receiver_displayname.trim()) {
      const receiver = await User.findOne({ username: req.body.receiver_displayname }).select('_id');
      if (!receiver) {
        return res.status(400).json({
          errors: [{ type: 'field', path: 'receiver_displayname', msg: 'Receiver profile not found by display name' }]
        });
      }
      req.body.receiver_id = receiver._id;
      delete req.body.receiver_displayname;
    }
    next();
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

export const mapverticalIds = async (req, res, next) => {
  try {
    const { vertical_ids } = req.body;

    if (!vertical_ids?.length || !Array.isArray(vertical_ids)) {
      return next();
    }

    const objectIds = [];
    const namesToLookup = [];

    for (const item of vertical_ids) {
      if (typeof item === 'string' && OBJECT_ID_HEX_REGEX.test(item)) {
        objectIds.push(mongoose.Types.ObjectId.createFromHexString(item));
      } else if (typeof item === 'string' && item.trim()) {
        namesToLookup.push(item.trim());
      }
    }

    if (namesToLookup.length > 0) {
      const verticals = await Vertical.find({ vertical_name: { $in: namesToLookup } }).select('_id vertical_name');
      const verticalMap = new Map(verticals.map(v => [v.vertical_name, v._id]));

      for (const name of namesToLookup) {
        const id = verticalMap.get(name);
        if (!id) {
          return res.status(400).json({
            error: `Vertical '${name}' not found. Please provide a valid vertical name or ID.`
          });
        }
        objectIds.push(id);
      }
    }

    req.body.vertical_ids = objectIds;
    next();
  } catch (err) {
    console.error('Error in mapverticalIds:', err);
    res.status(500).json({ error: `Server error while mapping vertical names to IDs ${err.message}` });
  }
};
