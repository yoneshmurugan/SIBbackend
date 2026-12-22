import express from "express";
import admin from "./firebase.mjs";
import { authenticateUser, handleValidation } from "./middleware.mjs";
import {
  signupValidator,
  loginValidator,
  updateProfileValidator,
  resetPasswordValidator,
  deleteAccountValidator,
  updatePasswordValidator,
} from "../../validators.mjs";
import { getWelcomeEmailTemplate, getPasswordResetTemplate } from "./emailTemplates.mjs";
import transporter from "./transporter.mjs";
import {User} from '../../schemas.mjs';
import { authenticateCookie, requireAdmin } from "../../middlewares.mjs";
import { createRateLimiter, escapeRegex, sendSafeError } from "../../utils/httpHelpers.mjs";

const router = express.Router();

const lookupLimiter = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: "lookup" });
const resetLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 5, keyPrefix: "reset" });
const passwordLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10, keyPrefix: "pw" });
const uploadLimiter = createRateLimiter({ windowMs: 60_000, max: 15, keyPrefix: "upload" });

const SESSION_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: "None",
};

const trimSignupInputs = (req, _res, next) => {
  if (req.body && typeof req.body === "object") {
    if (typeof req.body.username === "string") req.body.username = req.body.username.trim();
    if (typeof req.body.email === "string") req.body.email = req.body.email.trim();
  }
  next();
};

router.post("/signup", trimSignupInputs, signupValidator, handleValidation, async (req, res) => {
  const { username, email, phone_number, status, date_joined, password } = req.body;
  const cleanUsername = typeof username === "string" ? username.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const cleanPhone = typeof phone_number === "string" ? phone_number.replace(/[\s\-()]/g, "").trim() : "";
  const dateJoined = date_joined ? new Date(date_joined) : new Date();

  if (!cleanUsername || !cleanEmail) {
    return res.status(400).json({ error: "Username and email are required" });
  }

  let firebaseUser = null;
  try {
    const [existingUsername, existingEmail] = await Promise.all([
      User.findOne({
        username: { $regex: new RegExp(`^\\s*${escapeRegex(cleanUsername)}\\s*$`, "i") }
      }).select("_id"),
      User.findOne({
        email: { $regex: new RegExp(`^\\s*${escapeRegex(cleanEmail)}\\s*$`, "i") }
      }).select("_id")
    ]);

    if (existingUsername) {
      return res.status(409).json({ error: "Username is already taken by another member" });
    }
    if (existingEmail) {
      return res.status(409).json({ error: "Email address is already registered" });
    }

    firebaseUser = await admin.auth().createUser({
      email: cleanEmail,
      password,
      displayName: cleanUsername
    });

    const newUser = new User({
      user_id: firebaseUser.uid,
      email: cleanEmail,
      username: cleanUsername,
      phone_number: cleanPhone,
      status,
      date_joined: dateJoined
    });

    try {
      await newUser.save();
    } catch (dbError) {
      if (firebaseUser?.uid) {
        try {
          await admin.auth().deleteUser(firebaseUser.uid);
        } catch (rollbackErr) {
          console.error("Failed to rollback Firebase user after DB save error:", firebaseUser.uid, rollbackErr);
        }
      }
      if (dbError?.code === 11000) {
        return res.status(409).json({ error: "Username or email is already registered" });
      }
      throw dbError;
    }

    let emailSent = true;
    try {
      await transporter.sendMail({
        from: `"SIB - Sengundhar in Business" <${process.env.GMAIL || "sibconnect2025@gmail.com"}>`,
        to: cleanEmail,
        subject: "Your SIB Portal Login Credentials",
        html: getWelcomeEmailTemplate(cleanEmail, password)
      });
    } catch (mailError) {
      emailSent = false;
      console.error("Failed to send welcome email during /auth/signup:", mailError);
    }

    return res.status(201).json({ message: "User created", uid: newUser._id, emailSent });
  } catch (error) {
    if (error?.code === "auth/email-already-exists") {
      return res.status(409).json({ error: "Email address is already registered" });
    }
    return res.status(400).json({ error: error.message });
  }
});

router.put("/signupadmin", authenticateCookie, requireAdmin, async (req, res) => {
  const { username, email, password } = req.body || {};
  const cleanUsername = typeof username === "string" ? username.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!cleanUsername || !cleanEmail || typeof password !== "string" || password.length < 8) {
    return res.status(400).json({ error: "Valid username, email, and password (min 8 chars) are required" });
  }
  let userRecord = null;
  try {
    const existing = await User.findOne({ email: cleanEmail }).collation({ locale: "en", strength: 2 }).select("_id user_id").lean();
    if (!existing) {
      return res.status(404).json({ error: "User with this email not found in database" });
    }
    if (existing.user_id) {
      return res.status(409).json({ error: "User account is already linked to a Firebase UID" });
    }
    userRecord = await admin.auth().createUser({ email: cleanEmail, password, displayName: cleanUsername });
    const updatedUser = await User.findOneAndUpdate(
      { _id: existing._id, $or: [{ user_id: null }, { user_id: { $exists: false } }, { user_id: "" }] },
      { user_id: userRecord.uid },
      { new: true }
    );
    if (!updatedUser) {
      await admin.auth().deleteUser(userRecord.uid).catch(() => null);
      return res.status(409).json({ error: "User account could not be linked" });
    }
    return res.status(201).json({ message: "User created", uid: userRecord.uid, dbId: updatedUser._id });
  } catch (error) {
    if (userRecord?.uid) {
      await admin.auth().deleteUser(userRecord.uid).catch(() => null);
    }
    return sendSafeError(res, error, "Failed to link admin account");
  }
});

router.post("/sessionLogin", loginValidator, handleValidation, async (req, res) => {
  const idToken = req.body.idToken?.toString();
  const user_id = req.body.user_id?.toString();
  const admins = process.env.ADMIN_UIDS ? process.env.ADMIN_UIDS.split(",") : [];
  const expiresIn = parseInt(process.env.SESSION_EXPIRY) || 1209600000;
  let isadmin = false ;
  if (!idToken) {
    return res.status(400).json({ error: "Missing ID token" });
  }
  if (user_id && admins.map(id => id.trim()).filter(Boolean).includes(user_id)) {
    isadmin = true;
  }
  try {
    const sessionCookie = await admin.auth().createSessionCookie(idToken, { expiresIn });
    res.cookie("session", sessionCookie, {
      maxAge: expiresIn,
      httpOnly: true,
      secure: true,
      sameSite: "None",
    });
    // We keep the standard cookie for Web/Android, but also send it in the JSON for iOS!
    
    if (user_id) {
      await User.findOneAndUpdate({ user_id: user_id }, { last_signed_in: new Date() });
    }
    res.json({ message: "Session created", isadmin, sessionToken: sessionCookie });
  } catch (error) {
    console.error("Error creating session cookie:", error);
    res.status(401).json({ error: "Invalid token" });
  }
});

router.get("/profile", authenticateUser, (req, res) => {
  res.json({ user: req.user });
});

router.post("/sessionLogout", async (req, res) => {
  try {
    const token = req.cookies?.session || (req.headers?.authorization?.startsWith("Bearer ") ? req.headers.authorization.split("Bearer ")[1]?.trim() : "");
    if (token) {
      const decoded = await admin.auth().verifySessionCookie(token, false).catch(() => null);
      if (decoded?.uid) {
        await admin.auth().revokeRefreshTokens(decoded.uid).catch(() => null);
      }
    }
  } catch (_err) {
    // Best-effort revocation
  }
  res.clearCookie("session", SESSION_COOKIE_OPTS);
  res.json({ message: "Logged out" });
});

router.put("/updateProfile", authenticateUser, updateProfileValidator, handleValidation, async (req, res) => {
  const { displayName, password } = req.body;
  const authAgeSec = req.user?.auth_time ? Math.floor(Date.now() / 1000) - req.user.auth_time : Infinity;
  if (password && authAgeSec > 300) {
    return res.status(403).json({ error: "Recent re-authentication required to change password" });
  }
  try {
    const updatePayload = {};
    if (typeof displayName === "string" && displayName.trim()) updatePayload.displayName = displayName.trim();
    if (password) updatePayload.password = password;
    const updatedUser = await admin.auth().updateUser(req.user.uid, updatePayload);
    if (updatePayload.displayName) {
      await User.updateOne({ user_id: req.user.uid }, { $set: { username: updatePayload.displayName } });
    }
    res.json({ message: "Profile updated", uid: updatedUser.uid, displayName: updatedUser.displayName });
  } catch (error) {
    return sendSafeError(res, error, "Failed to update profile");
  }
});

router.post("/resetPassword", resetLimiter, resetPasswordValidator, handleValidation, async (req, res) => {
  const { email } = req.body;
  try {
    const cleanEmail = email.trim();
    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const [userPart, domainPart] = cleanEmail.split('@');
    const noDotsEmail = domainPart?.toLowerCase() === 'gmail.com' 
      ? `${userPart.replace(/\./g, '')}@${domainPart}` 
      : cleanEmail;

    const user = await User.findOne({
      $or: [
        { email: cleanEmail },
        { email: { $regex: new RegExp(`^${escapedEmail}$`, "i") } },
        { email: { $regex: new RegExp(`^${noDotsEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, "i") } }
      ]
    });
    if (!user || !user.email) {
      return res.status(404).json({ error: `No registered account found for "${email}". Please verify your email address or contact your chapter coordinator.` });
    }

    const link = await admin.auth().generatePasswordResetLink(user.email);
    await transporter.sendMail({
      from: '"SIB - Sengundhar in Business" <kairospredict@gmail.com>',
      to: user.email,
      subject: "Password Reset Request",
      html: getPasswordResetTemplate(link)
    });

    res.json({ message: "Password reset email sent successfully" });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post("/refreshSession", async (req, res) => {
  const expiresIn = parseInt(process.env.SESSION_EXPIRY, 10) || 1209600000;
  const idToken = typeof req.body?.idToken === "string" && req.body.idToken.trim()
    ? req.body.idToken.trim()
    : (typeof req.headers["x-id-token"] === "string" ? req.headers["x-id-token"].trim() : "");

  if (!idToken) {
    return res.status(400).json({ error: "Fresh ID token is required to refresh session" });
  }

  try {
    await admin.auth().verifyIdToken(idToken);
    const newSessionCookie = await admin.auth().createSessionCookie(idToken, { expiresIn });
    res.cookie("session", newSessionCookie, {
      maxAge: expiresIn,
      ...SESSION_COOKIE_OPTS,
    });
    res.json({ message: "Session refreshed", sessionToken: newSessionCookie });
  } catch (error) {
    return res.status(401).json({ error: "Invalid or expired ID token" });
  }
});

router.delete("/deleteAccount", authenticateUser, deleteAccountValidator, handleValidation, async (req, res) => {
  const authAgeSec = req.user?.auth_time ? Math.floor(Date.now() / 1000) - req.user.auth_time : Infinity;
  if (authAgeSec > 300) {
    return res.status(403).json({ error: "Recent re-authentication required to delete account" });
  }
  try {
    await User.updateOne({ user_id: req.user.uid }, { $set: { status: false, fcmTokens: [] } });
    await admin.auth().deleteUser(req.user.uid);
    res.clearCookie("session", SESSION_COOKIE_OPTS);
    res.json({ message: "User deleted" });
  } catch (error) {
    return sendSafeError(res, error, "Failed to delete account");
  }
});

router.post("/updatePassword", passwordLimiter, updatePasswordValidator, handleValidation, async (req, res) => {
  const { email, oldPassword, newPassword } = req.body;
  try {
    const response = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + process.env.FIREBASE_API_KEY, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: oldPassword, returnSecureToken: true }),
    });

    const data = await response.json();
    if (!data.idToken) {
      return res.status(401).json({ error: "Old password is incorrect" });
    }
    const user = await admin.auth().getUserByEmail(email);
    await admin.auth().updateUser(user.uid, { password: newPassword });
    res.json({ message: "Password updated successfully" });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.get("/getuser", authenticateCookie, async (req, res) => {
  try {
    const userId = req.user && req.user.uid;
    if (!userId) {
      return res.status(400).json({ error: "Missing user id." });
    }
    const userObj = await User.findOne({ user_id: userId }).select("-fcmTokens").lean();
    if (userObj) {
      userObj.current_ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || req.ip;
    }
    res.json(userObj);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

import multer from 'multer'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed!'), false);
    }
    cb(null, true);
  }
});

router.post('/upload/photo', uploadLimiter, upload.single('photo'), async (req, res) => {
  try {
    if (!req.file) throw new Error('No file uploaded');
    const { default: sharp } = await import('sharp');
    const processedBuffer = await sharp(req.file.buffer)
      .resize({ width: 800, withoutEnlargement: true })
      .jpeg({ quality: 75 })
      .toBuffer();

    const bucket = admin.storage().bucket();
    const fileName = `photos/${Date.now()}_${req.file.originalname.replace(/\s/g, '_')}.jpg`;
    const file = bucket.file(fileName);

    await file.save(processedBuffer, {
      metadata: {
        contentType: 'image/jpeg'
      }
    });
    await file.makePublic();
    const publicUrl = `https://storage.googleapis.com/${bucket.name}/${fileName}`;

    res.status(200).json({ message: 'Photo uploaded and processed!', url: publicUrl });
  } catch (err) {
    console.error(err);
    res.status(400).json({ error: err.message });
  }
});

router.post("/register-fcm-token", authenticateCookie, async (req, res) => {
  try {
    const { fcmToken } = req.body || {};
    if (typeof fcmToken !== "string" || !fcmToken.trim() || fcmToken.trim().length > 512) {
      return res.status(400).json({ error: "Valid FCM token string is required" });
    }
    const cleanToken = fcmToken.trim();
    const userId = req.user && req.user.uid;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    await User.updateOne({ user_id: userId }, { $pull: { fcmTokens: cleanToken } });
    await User.updateOne(
      { user_id: userId },
      { $push: { fcmTokens: { $each: [cleanToken], $slice: -10 } } }
    );
    res.json({ message: "FCM token registered successfully" });
  } catch (error) {
    return sendSafeError(res, error, "Failed to register FCM token");
  }
});

router.post("/remove-fcm-token", authenticateCookie, async (req, res) => {
  try {
    const { fcmToken } = req.body || {};
    if (typeof fcmToken !== "string" || !fcmToken.trim() || fcmToken.trim().length > 512) {
      return res.status(400).json({ error: "Valid FCM token string is required" });
    }
    const cleanToken = fcmToken.trim();
    const userId = req.user && req.user.uid;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });

    await User.updateOne(
      { user_id: userId },
      { $pull: { fcmTokens: cleanToken } }
    );
    res.json({ message: "FCM token removed successfully" });
  } catch (error) {
    return sendSafeError(res, error, "Failed to remove FCM token");
  }
});

// Lookup email by identifier (email or phone)
router.post("/lookup-email", lookupLimiter, async (req, res) => {
  try {
    const { identifier } = req.body || {};
    if (typeof identifier !== "string" || !identifier.trim() || identifier.trim().length > 120) {
      return res.status(400).json({ error: "Valid identifier string is required" });
    }
    const cleanIdentifier = identifier.trim();

    // If it's an email, verify it exists in MongoDB
    if (cleanIdentifier.includes("@")) {
      const escapedEmail = escapeRegex(cleanIdentifier);
      const [userPart, domainPart] = cleanIdentifier.split("@");
      const noDotsEmail = domainPart?.toLowerCase() === "gmail.com"
        ? `${userPart.replace(/\./g, "")}@${domainPart}`
        : cleanIdentifier;

      const user = await User.findOne({
        $or: [
          { email: cleanIdentifier },
          { email: { $regex: new RegExp(`^${escapedEmail}$`, "i") } },
          { email: { $regex: new RegExp(`^${escapeRegex(noDotsEmail)}$`, "i") } }
        ]
      }).select("email").lean();
      if (!user || !user.email) {
        return res.status(404).json({ error: `No registered account found for "${cleanIdentifier}". Please verify your email or contact chapter coordinator.` });
      }
      return res.json({ email: user.email });
    }

    // Otherwise, assume it's a phone number. Clean it up (strip spaces, hyphens).
    const cleanPhone = cleanIdentifier.replace(/[\s\-()]/g, "");
    if (!/^\+?\d{6,15}$/.test(cleanPhone)) {
      return res.status(400).json({ error: "Please enter a valid email or phone number." });
    }

    // Find the user by phone number (exact or escaped suffix)
    const user = await User.findOne({
      $or: [
        { phone_number: cleanPhone },
        { phone_number: { $regex: new RegExp(`${escapeRegex(cleanPhone)}$`) } }
      ]
    }).select("email").lean();

    if (!user || !user.email) {
      return res.status(404).json({ error: `No registered account found with phone number "${cleanIdentifier}".` });
    }

    return res.json({ email: user.email });
  } catch (error) {
    return sendSafeError(res, error, "Internal server error during lookup");
  }
});

export default router;
