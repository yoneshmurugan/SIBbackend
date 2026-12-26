import router from "./CoordinatorRoute.mjs";
import RegionRouter from "./regions/regionRoute.mjs";
import VerticalRouter from './verticals/verticalRoute.mjs'
import express from 'express'
import { Chapter, Membership, OneToOneMeeting, Referral, TYFTB, Vertical, Region, User, MemberProfile, Inquiry } from "../../schemas.mjs";
import mongoose from 'mongoose';
import { requireAdmin } from "../../middlewares.mjs";
import admin from "../Auth/firebase.mjs";
import transporter from "../Auth/transporter.mjs";
import { getWelcomeEmailTemplate, getEmailUpdatedResetTemplate } from "../Auth/emailTemplates.mjs";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+?[0-9]{7,20}$/;

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const caseInsensitiveExactRegex = (value) =>
  new RegExp(`^\\s*${escapeRegex(String(value).trim())}\\s*$`, 'i');

const addMonths = (date, months) => {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
};

async function computeNextIdno() {
  const existingMemberships = await Membership.find({ idno: { $exists: true, $ne: null } })
    .select('idno')
    .lean();
  let maxIdnoNum = 1000;
  for (const m of existingMemberships) {
    const match = String(m.idno || '').match(/^SIB(\d+)$/i);
    if (match) {
      const num = parseInt(match[1], 10);
      if (!Number.isNaN(num) && num > maxIdnoNum) {
        maxIdnoNum = num;
      }
    }
  }
  return `SIB${maxIdnoNum + 1}`;
}

const AdminRouter = express.Router();

AdminRouter.use('/region', RegionRouter)
AdminRouter.use('/vertical', VerticalRouter)
AdminRouter.use('/coordinator', router)

AdminRouter.get('/chapter-performance', async (req, res) => {
    try {
        const time = req.query.time || 'all_time'; // 'month', 'week', 'year'
        let dateFilter = {};

        if (time === 'year') {
            const lastYear = new Date();
            lastYear.setFullYear(lastYear.getFullYear() - 1);
            dateFilter = { $gte: lastYear };
        } else if (time === 'month') {
            const lastMonth = new Date();
            lastMonth.setDate(lastMonth.getDate() - 30);
            dateFilter = { $gte: lastMonth };
        } else if (time === 'week') {
            const lastWeek = new Date();
            lastWeek.setDate(lastWeek.getDate() - 7);
            dateFilter = { $gte: lastWeek };
        }

        const addDateMatch = (pipeline, dateField) => {
            if (time !== 'all_time') {
                pipeline.unshift({ $match: { [dateField]: dateFilter } });
            }
            return pipeline;
        };

        const [chapters, members, referrals, m2ms, tyftbs] = await Promise.all([
            Chapter.aggregate([
                {
                    $lookup: {
                        from: 'regions',
                        localField: 'region_id',
                        foreignField: '_id',
                        as: 'region'
                    }
                },
                { $unwind: '$region' },
                {
                    $project: {
                        chapter_name: 1,
                        'region.region_name': 1
                    }
                }
            ]),
            Membership.aggregate([
                { $match: { membership_status: true } },
                {
                    $group: {
                        _id: '$chapter_id',
                        total_members: { $sum: 1 }
                    }
                }
            ]),
            Referral.aggregate(
                addDateMatch([
                    {
                        $lookup: {
                            from: 'chapter_memberships',
                            localField: 'referrer_id',
                            foreignField: 'user_id',
                            as: 'referrer'
                        }
                    },
                    { $unwind: '$referrer' },
                    {
                        $group: {
                            _id: '$referrer.chapter_id',
                            total_referrals: { $sum: 1 }
                        }
                    }
                ], 'createdAt')
            ),
            OneToOneMeeting.aggregate(
                addDateMatch([
                    {
                        $lookup: {
                            from: 'chapter_memberships',
                            localField: 'member1_id',
                            foreignField: 'user_id',
                            as: 'member'
                        }
                    },
                    { $unwind: '$member' },
                    {
                        $group: {
                            _id: '$member.chapter_id',
                            total_m2m: { $sum: 1 }
                        }
                    }
                ], 'createdAt')
            ),
            TYFTB.aggregate(
                addDateMatch([
                    {
                        $lookup: {
                            from: 'chapter_memberships',
                            localField: 'payer_id',
                            foreignField: 'user_id',
                            as: 'payer'
                        }
                    },
                    { $unwind: '$payer' },
                    {
                        $group: {
                            _id: '$payer.chapter_id',
                            total_business_amount: { $sum: '$business_amount' }
                        }
                    }
                ], 'createdAt')
            )
        ]);
        res.status(200).json({ chapters, members, referrals, m2ms, tyftbs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

AdminRouter.get('/chapter-performance/:id', async (req, res) => {
    try {
        const time = req.query.time || 'all_time'; // 'month', 'week', 'year'
        let dateFilter = {};

        const chapterId = req.params.id;

        if (time === 'year') {
            const lastYear = new Date();
            lastYear.setFullYear(lastYear.getFullYear() - 1);
            dateFilter = { $gte: lastYear };
        } else if (time === 'month') {
            const lastMonth = new Date();
            lastMonth.setDate(lastMonth.getDate() - 30);
            dateFilter = { $gte: lastMonth };
        } else if (time === 'week') {
            const lastWeek = new Date();
            lastWeek.setDate(lastWeek.getDate() - 7);
            dateFilter = { $gte: lastWeek };
        }

        const addDateMatch = (pipeline, dateField) => {
            if (time !== 'all_time') {
                pipeline.unshift({ $match: { [dateField]: dateFilter } });
            }
            return pipeline;
        };

        // Get chapter info
        const chapter = await Chapter.findById(chapterId).select('chapter_name region_id');
        if (!chapter) {
            return res.status(404).json({ error: 'Chapter not found' });
        }

        // Get region info
        const region = await Region.findById(chapter.region_id).select('region_name');

        // Get member count
        const members = await Membership.countDocuments({ chapter_id: chapterId, membership_status: true });

        // Get referrals count
        const referralsAgg = await Referral.aggregate(
            addDateMatch([
                {
                    $lookup: {
                        from: 'chapter_memberships',
                        localField: 'referrer_id',
                        foreignField: 'user_id',
                        as: 'referrer'
                    }
                },
                { $unwind: '$referrer' },
                { $project : { chapter_id: 1, 'referrer.chapter_id': 1 } },
            ], 'createdAt')
        );

        const referrals = referralsAgg.filter(r => r.referrer.chapter_id.toString() === chapterId).length;

        // Get m2m count
        const m2msAgg = await OneToOneMeeting.aggregate(
            addDateMatch([
                {
                    $lookup: {
                        from: 'chapter_memberships',
                        localField: 'member1_id',
                        foreignField: 'user_id',
                        as: 'member'
                    }
                },
                { $unwind: '$member' },
                { $project : { chapter_id: 1, 'member.chapter_id': 1 } },
            ], 'createdAt')
        );
        const m2ms = m2msAgg.filter(m => m.member.chapter_id.toString() === chapterId).length;

        // Get TYFTB business amount
        const tyftbsAgg = await TYFTB.aggregate(
            addDateMatch([
                {
                    $lookup: {
                        from: 'chapter_memberships',
                        localField: 'payer_id',
                        foreignField: 'user_id',
                        as: 'payer'
                    }
                },
                { $unwind: '$payer' },
                { $project : { chapter_id: 1, 'payer.chapter_id': 1, business_amount: 1 } },
            ], 'createdAt')
        );
        const tyftbs = tyftbsAgg
            .filter(t => t.payer.chapter_id.toString() === chapterId)
            .reduce((sum, t) => {
                if (!t.business_amount) return sum;
                const val = typeof t.business_amount === 'object' && t.business_amount.$numberDecimal !== undefined
                    ? parseFloat(String(t.business_amount.$numberDecimal))
                    : parseFloat(String(t.business_amount));
                return sum + (Number.isFinite(val) ? val : 0);
            }, 0);

        res.status(200).json({
            chapter: {
                id: chapterId,
                name: chapter.chapter_name,
                region: region?.region_name ?? null
            },
            members,
            referrals,
            m2ms,
            tyftbs
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

AdminRouter.get('/stats', async (_req, res) => {
    try {
        const now = new Date();
        const start = new Date(now.getFullYear(), now.getMonth() - 11, 1);

        const tyftbTotal = await TYFTB.aggregate([
            {
                $group: {
                    _id: null,
                    totalBusinessAmount: { $sum: '$business_amount' }
                }
            }
        ]);
        const totalRevenue = parseInt(tyftbTotal[0]?.totalBusinessAmount ?? 0, 10);

        const referralCount = await Referral.countDocuments();

        const tyftbMonthly = await TYFTB.aggregate([
            {
                $match: {
                    createdAt: { $gte: start }
                }
            },
            {
                $group: {
                    _id: {
                        year: { $year: '$createdAt' },
                        month: { $month: '$createdAt' }
                    },
                    totalBusinessAmount: { $sum: '$business_amount' },
                    count: { $sum: 1 }
                }
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } }
        ]);

        const referralMonthly = await Referral.aggregate([
            {
                $match: {
                    createdAt: { $gte: start }
                }
            },
            {
                $group: {
                    _id: {
                        year: { $year: '$createdAt' },
                        month: { $month: '$createdAt' }
                    },
                    count: { $sum: 1 }
                }
            },
            { $sort: { '_id.year': 1, '_id.month': 1 } }
        ]);

        const monthNames = [
            'January', 'February', 'March', 'April', 'May', 'June',
            'July', 'August', 'September', 'October', 'November', 'December'
        ];
        const report = [];
        for (let i = 0; i < 12; i++) {
            const date = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1);
            const year = date.getFullYear();
            const month = date.getMonth() + 1;

            const tyftb = tyftbMonthly.find(
                r => r._id.year === year && r._id.month === month
            );
            const referral = referralMonthly.find(
                r => r._id.year === year && r._id.month === month
            );

            report.push({
                month: `${monthNames[month - 1]} ${year}`,
                tyftbCount: tyftb ? tyftb.count : 0,
                referralCount: referral ? referral.count : 0,
                totalBusinessAmount: tyftb ? tyftb.totalBusinessAmount : 0
            });
        }

        res.status(200).json({
            referralCount,
            tyftbTotal: totalRevenue,
            last12MonthsReport: report
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

AdminRouter.get('/chapter-revenue', async (req, res) => {
    try {
        const chaptersRevenue = await TYFTB.aggregate([
            {
                $lookup: {
                    from: 'chapter_memberships',
                    localField: 'payer_id',
                    foreignField: 'user_id',
                    as: 'payer'
                }
            },
            { $unwind: '$payer' },
            {
                $lookup: {
                    from: 'chapters',
                    localField: 'payer.chapter_id',
                    foreignField: '_id',
                    as: 'chapter'
                }
            },
            { $unwind: '$chapter' },
            {
                $group: {
                    _id: '$chapter._id',
                    chapter_name: { $first: '$chapter.chapter_name' },
                    total_business_amount: { $sum: '$business_amount' }
                }
            },
            {
                $project: {
                    chapter_name: 1,
                    total_business_amount: 1,
                    _id: 0
                }
            }
        ]);
        res.status(200).json(chaptersRevenue);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

AdminRouter.delete('/user', requireAdmin, async (req, res) => {
    try {
        const userId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
        if (!userId) {
            return res.status(400).json({ error: 'userId query parameter is required' });
        }
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ error: 'Invalid userId' });
        }

        let membership = await Membership.findById(userId).populate('user_id');
        let user = membership?.user_id || null;

        if (!membership) {
            user = await User.findById(userId);
            if (user) {
                membership = await Membership.findOne({ user_id: user._id });
            }
        }

        if (!user) {
            return res.status(404).json({ error: 'Membership or user not found' });
        }

        if (req.uid && user.user_id && String(user.user_id) === String(req.uid)) {
            return res.status(400).json({ error: 'Admins cannot delete their own active account' });
        }

        if (user.user_id) {
            try {
                await admin.auth().deleteUser(user.user_id);
            } catch (firebaseErr) {
                if (firebaseErr.code !== 'auth/user-not-found') {
                    throw firebaseErr;
                }
            }
        }

        const affectedChapterIds = (await Membership.find({ user_id: user._id }).select('chapter_id').lean()).map(m => m.chapter_id).filter(Boolean);
        await Promise.all([
            MemberProfile.deleteOne({ user_id: user._id }),
            User.findByIdAndDelete(user._id),
            Membership.deleteMany({ user_id: user._id })
        ]);
        if (affectedChapterIds.length > 0) {
            await Chapter.updateMany(
                { _id: { $in: affectedChapterIds }, current_member_count: { $gt: 0 } },
                { $inc: { current_member_count: -1 } }
            ).catch(() => null);
        }

        res.status(200).json({ message: 'User and related data deleted successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});


AdminRouter.put('/blockuser', async (req, res) => {
    try {
        const { userIds, block } = req.body;
        if (!Array.isArray(userIds)) {
            return res.status(400).json({ error: 'userIds must be an array' });
        }

        for (const id of userIds) {
            const membership = await Membership.findById(id).populate('user_id');
            if (membership && membership.user_id) {
                const user = membership.user_id;
                
                membership.membership_status = !block;
                await membership.save();

                user.status = !block;
                await user.save();

                if (user.user_id) {
                    try {
                        await admin.auth().updateUser(user.user_id, { disabled: block });
                    } catch (firebaseErr) {
                        console.error("Firebase update failed for", user.user_id, firebaseErr);
                    }
                }
            }
        }
        res.status(200).json({ message: `Successfully ${block ? 'suspended' : 'reactivated'} users.` });
    } catch (error) {
        console.error("Error in /blockuser:", error);
        res.status(500).json({ error: error.message });
    }
});


AdminRouter.put('/change-username', requireAdmin, async (req, res) => {
  try {
    const { user_id, new_username } = req.body || {};
    const trimmedUsername = typeof new_username === 'string' ? new_username.trim() : '';

    if (!user_id || !trimmedUsername) {
      return res.status(400).json({ error: "user_id and new_username are required" });
    }

    if (!mongoose.Types.ObjectId.isValid(String(user_id))) {
      return res.status(400).json({ error: "Invalid user_id" });
    }

    if (trimmedUsername.length < 2 || trimmedUsername.length > 50) {
      return res.status(400).json({ error: "Username must be between 2 and 50 characters" });
    }

    const targetUser = await User.findById(user_id);
    if (!targetUser) {
      return res.status(404).json({ error: "User not found" });
    }

    // Check if new_username is already taken by another user (case-insensitive, regex-escaped)
    const existingUser = await User.findOne({
      _id: { $ne: targetUser._id },
      username: { $regex: caseInsensitiveExactRegex(trimmedUsername) }
    }).select('_id');

    if (existingUser) {
      return res.status(409).json({ error: "Username is already taken by another member" });
    }

    const previousUsername = targetUser.username;
    let firebaseSynced = false;
    if (targetUser.user_id) {
      try {
        await admin.auth().updateUser(targetUser.user_id, { displayName: trimmedUsername });
        firebaseSynced = true;
      } catch (fbErr) {
        if (fbErr.code !== 'auth/user-not-found') {
          throw fbErr;
        }
      }
    }

    let updatedUser;
    try {
      updatedUser = await User.findByIdAndUpdate(
        targetUser._id,
        { $set: { username: trimmedUsername } },
        { new: true, runValidators: true }
      );
    } catch (dbErr) {
      if (firebaseSynced && targetUser.user_id) {
        await admin.auth().updateUser(targetUser.user_id, { displayName: previousUsername }).catch((rollbackErr) => {
          console.error("Failed to rollback Firebase displayName:", rollbackErr);
        });
      }
      if (dbErr?.code === 11000) {
        return res.status(409).json({ error: "Username is already taken by another member" });
      }
      throw dbErr;
    }

    return res.status(200).json({ message: "Username successfully updated", user: updatedUser });
  } catch (error) {
    console.error("Error changing username:", error);
    return res.status(500).json({ error: error.message || "Internal server error" });
  }
});

AdminRouter.put('/change-email', requireAdmin, async (req, res) => {
  try {
    const { user_id, new_email } = req.body || {};
    const normalizedEmail = typeof new_email === 'string' ? new_email.trim().toLowerCase() : '';

    if (!user_id || !normalizedEmail) {
      return res.status(400).json({ error: "user_id and new_email are required" });
    }

    if (!mongoose.Types.ObjectId.isValid(String(user_id))) {
      return res.status(400).json({ error: "Invalid user_id" });
    }

    if (normalizedEmail.length > 100 || !EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ error: "Please provide a valid email address" });
    }

    const user = await User.findById(user_id);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    if (!user.user_id) {
      return res.status(400).json({ error: "User does not have a linked Firebase account" });
    }

    const existingDbUser = await User.findOne({
      _id: { $ne: user._id },
      email: { $regex: caseInsensitiveExactRegex(normalizedEmail) }
    }).select('_id');

    if (existingDbUser) {
      return res.status(409).json({ error: "Email address is already in use by another member" });
    }

    try {
      const firebaseExisting = await admin.auth().getUserByEmail(normalizedEmail);
      if (firebaseExisting && firebaseExisting.uid !== user.user_id) {
        return res.status(409).json({ error: "Email address is already associated with another login account" });
      }
    } catch (fbLookupErr) {
      if (fbLookupErr.code !== 'auth/user-not-found') {
        throw fbLookupErr;
      }
    }

    let previousFirebaseEmail = user.email;
    try {
      const currentFirebaseUser = await admin.auth().getUser(user.user_id);
      if (currentFirebaseUser?.email) {
        previousFirebaseEmail = currentFirebaseUser.email;
      }
    } catch (fbGetErr) {
      if (fbGetErr.code === 'auth/user-not-found') {
        return res.status(404).json({ error: "Firebase authentication account not found" });
      }
      throw fbGetErr;
    }

    try {
      await admin.auth().updateUser(user.user_id, { email: normalizedEmail });
    } catch (fbUpdateErr) {
      if (fbUpdateErr.code === 'auth/email-already-exists') {
        return res.status(409).json({ error: "Email address is already associated with another login account" });
      }
      if (fbUpdateErr.code === 'auth/invalid-email') {
        return res.status(400).json({ error: "Please provide a valid email address" });
      }
      throw fbUpdateErr;
    }

    let updatedUser;
    try {
      updatedUser = await User.findByIdAndUpdate(
        user._id,
        { $set: { email: normalizedEmail } },
        { new: true, runValidators: true }
      );
    } catch (dbErr) {
      if (previousFirebaseEmail && previousFirebaseEmail.toLowerCase() !== normalizedEmail) {
        await admin.auth().updateUser(user.user_id, { email: previousFirebaseEmail }).catch((rollbackErr) => {
          console.error("Failed to rollback Firebase email after DB failure:", rollbackErr);
        });
      }
      if (dbErr?.code === 11000) {
        return res.status(409).json({ error: "Email address is already in use by another member" });
      }
      throw dbErr;
    }

    let emailSent = false;
    try {
      const resetLink = await admin.auth().generatePasswordResetLink(normalizedEmail);
      const template = getEmailUpdatedResetTemplate({
        username: updatedUser.username,
        newEmail: normalizedEmail,
        resetLink
      });
      const senderEmail = process.env.GMAIL || 'sibconnect2025@gmail.com';
      await transporter.sendMail({
        from: `"SIB - Sengunthar In Business" <${senderEmail}>`,
        to: normalizedEmail,
        subject: template.subject,
        text: template.text,
        html: template.html
      });
      emailSent = true;
    } catch (mailErr) {
      console.error("Failed to send email-updated reset notification:", mailErr);
    }

    return res.status(200).json({
      message: emailSent
        ? "Email successfully updated and password reset notification sent"
        : "Email successfully updated, but notification email could not be sent",
      user: updatedUser,
      emailSent
    });
  } catch (error) {
    console.error("Error changing email:", error);
    return res.status(500).json({ error: error.message || "Internal server error" });
  }
});

AdminRouter.post('/create-member', requireAdmin, async (req, res) => {
  try {
    const {
      username,
      email,
      phone_number,
      password,
      role,
      chapter_name,
      chapter_id,
      join_date,
      renewal_date,
      status,
      membership_status
    } = req.body || {};

    const cleanUsername = typeof username === 'string' ? username.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPhone = typeof phone_number === 'string' ? phone_number.replace(/[\s\-()]/g, '').trim() : '';
    const rawPassword = typeof password === 'string' ? password : '';
    const cleanRole = typeof role === 'string' ? role.trim() : '';
    const cleanChapterId = typeof chapter_id === 'string' ? chapter_id.trim() : '';
    const cleanChapterName = typeof chapter_name === 'string' ? chapter_name.trim() : '';

    if (!cleanUsername || cleanUsername.length < 2 || cleanUsername.length > 50) {
      return res.status(400).json({ error: "Username must be between 2 and 50 characters" });
    }
    if (!cleanEmail || cleanEmail.length > 100 || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: "Please provide a valid email address" });
    }
    if (!cleanPhone || !PHONE_REGEX.test(cleanPhone)) {
      return res.status(400).json({ error: "Please provide a valid phone number" });
    }
    if (!rawPassword || rawPassword.length < 6 || rawPassword.length > 128) {
      return res.status(400).json({ error: "Password must be between 6 and 128 characters" });
    }
    if (!cleanRole || cleanRole.length > 50) {
      return res.status(400).json({ error: "Valid role (max 50 characters) is required" });
    }
    if (!cleanChapterId && !cleanChapterName) {
      return res.status(400).json({ error: "chapter_id or chapter_name is required" });
    }
    if (cleanChapterId && !mongoose.Types.ObjectId.isValid(cleanChapterId)) {
      return res.status(400).json({ error: "Invalid chapter_id" });
    }

    const joinDate = join_date !== undefined && join_date !== null && String(join_date).trim() !== ''
      ? new Date(join_date)
      : new Date();
    if (Number.isNaN(joinDate.getTime())) {
      return res.status(400).json({ error: "join_date must be a valid date" });
    }

    const renewalDate = renewal_date !== undefined && renewal_date !== null && String(renewal_date).trim() !== ''
      ? new Date(renewal_date)
      : addMonths(joinDate, 6);
    if (Number.isNaN(renewalDate.getTime())) {
      return res.status(400).json({ error: "renewal_date must be a valid date" });
    }
    if (renewalDate < joinDate) {
      return res.status(400).json({ error: "renewal_date must be on or after join_date" });
    }

    const chapter = cleanChapterId
      ? await Chapter.findById(cleanChapterId).select('_id chapter_name region_id')
      : await Chapter.findOne({ chapter_name: { $regex: caseInsensitiveExactRegex(cleanChapterName) } }).select('_id chapter_name region_id');

    if (!chapter) {
      return res.status(404).json({ error: "Chapter not found" });
    }

    const [existingUsername, existingEmail] = await Promise.all([
      User.findOne({ username: { $regex: caseInsensitiveExactRegex(cleanUsername) } }).select('_id'),
      User.findOne({ email: { $regex: caseInsensitiveExactRegex(cleanEmail) } }).select('_id')
    ]);

    if (existingUsername) {
      return res.status(409).json({ error: "Username is already taken by another member" });
    }
    if (existingEmail) {
      return res.status(409).json({ error: "Email address is already registered" });
    }

    try {
      const existingFb = await admin.auth().getUserByEmail(cleanEmail);
      if (existingFb) {
        return res.status(409).json({ error: "Email address is already registered" });
      }
    } catch (fbLookupErr) {
      if (fbLookupErr.code !== 'auth/user-not-found') {
        throw fbLookupErr;
      }
    }

    const idno = await computeNextIdno();

    let firebaseUser = null;
    let newUser = null;
    let userSaved = false;
    let savedMembership = null;

    try {
      firebaseUser = await admin.auth().createUser({
        email: cleanEmail,
        password: rawPassword,
        displayName: cleanUsername
      });

      newUser = new User({
        user_id: firebaseUser.uid,
        username: cleanUsername,
        email: cleanEmail,
        phone_number: cleanPhone,
        status: typeof status === 'boolean' ? status : true,
        date_joined: joinDate
      });
      await newUser.save();
      userSaved = true;

      const newMembership = new Membership({
        user_id: newUser._id,
        idno,
        chapter_id: chapter._id,
        role: cleanRole,
        membership_status: typeof membership_status === 'boolean' ? membership_status : true,
        join_date: joinDate,
        renewal_date: renewalDate
      });
      savedMembership = await newMembership.save();
      if (chapter.region_id) {
        await MemberProfile.findOneAndUpdate(
          { user_id: newUser._id },
          {
            $setOnInsert: {
              user_id: newUser._id,
              chapter_id: chapter._id,
              region_id: chapter.region_id,
            }
          },
          { upsert: true, setDefaultsOnInsert: true }
        ).catch((profileErr) => {
          console.error("Failed to seed MemberProfile in /admin/create-member:", newUser._id, profileErr);
        });
      }
    } catch (createErr) {
      if (userSaved && newUser?._id) {
        await MemberProfile.deleteOne({ user_id: newUser._id }).catch(() => null);
        await User.findByIdAndDelete(newUser._id).catch((rollbackErr) => {
          console.error("Failed to rollback MongoDB User in /admin/create-member:", newUser._id, rollbackErr);
        });
      }
      if (firebaseUser?.uid) {
        await admin.auth().deleteUser(firebaseUser.uid).catch((rollbackErr) => {
          console.error("Failed to rollback Firebase user in /admin/create-member:", firebaseUser.uid, rollbackErr);
        });
      }
      if (createErr?.code === 'auth/email-already-exists' || createErr?.code === 11000) {
        return res.status(409).json({ error: "Username or email is already registered" });
      }
      if (createErr?.name === 'ValidationError') {
        return res.status(400).json({ error: createErr.message });
      }
      throw createErr;
    }

    let emailSent = false;
    try {
      const senderEmail = process.env.GMAIL || 'sibconnect2025@gmail.com';
      await transporter.sendMail({
        from: `"SIB - Sengundhar in Business" <${senderEmail}>`,
        to: cleanEmail,
        subject: "Your SIB Portal Login Credentials",
        html: getWelcomeEmailTemplate(cleanEmail, rawPassword)
      });
      emailSent = true;
    } catch (mailErr) {
      console.error("Failed to send welcome email in /admin/create-member:", mailErr);
    }

    return res.status(201).json({
      message: 'Member created successfully',
      uid: newUser._id,
      membership: savedMembership,
      idno,
      emailSent
    });
  } catch (error) {
    console.error("Error in POST /admin/create-member:", error);
    return res.status(500).json({ error: error.message || "Internal server error" });
  }
});


AdminRouter.put('/transfer-chapter', async (req, res) => {
  try {
    const { userId, targetChapterId } = req.body;
    if (!userId || !targetChapterId) {
      return res.status(400).json({ error: 'userId and targetChapterId are required' });
    }

    const chapterExists = await Chapter.findById(targetChapterId);
    if (!chapterExists) {
      return res.status(404).json({ error: 'Target chapter not found' });
    }

    const membership = await Membership.findOne({ user_id: userId });
    const profile = await MemberProfile.findOne({ user_id: userId });

    if (!membership || !profile) {
      return res.status(404).json({ error: 'Member not found' });
    }

    if (membership.chapter_id.toString() === targetChapterId) {
      return res.status(400).json({ error: 'Member is already in this chapter' });
    }

    membership.chapter_id = targetChapterId;
    membership.role = 'Member';
    await membership.save();

    profile.chapter_id = targetChapterId;
    await profile.save();

    res.status(200).json({ message: 'Chapter successfully transferred' });
  } catch (error) {
    console.error("Error in /transfer-chapter:", error);
    res.status(500).json({ error: error.message });
  }
});

AdminRouter.get('/members-search', async (req, res) => {
  try {
    const memberships = await Membership.aggregate([
      {
        $lookup: {
          from: 'users',
          localField: 'user_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'chapters',
          localField: 'chapter_id',
          foreignField: '_id',
          as: 'chapter'
        }
      },
      { $unwind: { path: '$chapter', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 1,
          user_id: 1,
          username: '$user.username',
          status: '$user.status',
          chapter_id: 1,
          chapter_name: '$chapter.chapter_name',
          role: 1
        }
      }
    ]);
    res.status(200).json(memberships);
  } catch (error) {
    console.error("Error in /members-search:", error);
    res.status(500).json({ error: error.message });
  }
});
const VALID_INQUIRY_STATUSES = ['new', 'read', 'replied', 'called', 'converted', 'archived'];

AdminRouter.get('/inquiries', requireAdmin, async (req, res) => {
  try {
    const { status, search } = req.query;
    const filter = {};

    if (status && status !== 'all') {
      if (!VALID_INQUIRY_STATUSES.includes(status)) {
        return res.status(400).json({ error: 'Invalid status filter' });
      }
      filter.status = status;
    }

    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { name: regex },
        { email: regex },
        { phone: regex },
        { business: regex },
        { message: regex }
      ];
    }

    const [inquiries, statusAgg] = await Promise.all([
      Inquiry.find(filter).sort({ createdAt: -1 }).lean(),
      Inquiry.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);

    const counts = {
      total: 0,
      new: 0,
      read: 0,
      replied: 0,
      called: 0,
      converted: 0,
      archived: 0
    };

    for (const row of statusAgg) {
      const count = row.count || 0;
      counts.total += count;
      if (Object.prototype.hasOwnProperty.call(counts, row._id)) {
        counts[row._id] = count;
      }
    }

    res.status(200).json({ inquiries, counts });
  } catch (error) {
    console.error("Error in GET /admin/inquiries:", error);
    res.status(500).json({ error: error.message });
  }
});

AdminRouter.put('/inquiries/:id/status', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid inquiry ID' });
    }

    if (!status || !VALID_INQUIRY_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Must be one of: ${VALID_INQUIRY_STATUSES.join(', ')}`
      });
    }

    const inquiry = await Inquiry.findByIdAndUpdate(
      id,
      { $set: { status } },
      { new: true, runValidators: true }
    ).lean();

    if (!inquiry) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }

    res.status(200).json({ success: true, inquiry, message: 'Inquiry status updated' });
  } catch (error) {
    console.error("Error in PUT /admin/inquiries/:id/status:", error);
    res.status(500).json({ error: error.message });
  }
});

AdminRouter.delete('/inquiries/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid inquiry ID' });
    }

    const deleted = await Inquiry.findByIdAndDelete(id).lean();
    if (!deleted) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }

    res.status(200).json({ success: true, message: 'Inquiry deleted successfully', id });
  } catch (error) {
    console.error("Error in DELETE /admin/inquiries/:id:", error);
    res.status(500).json({ error: error.message });
  }
});

export default AdminRouter;
