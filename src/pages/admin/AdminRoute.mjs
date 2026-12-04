import router from "./CoordinatorRoute.mjs";
import RegionRouter from "./regions/regionRoute.mjs";
import VerticalRouter from './verticals/verticalRoute.mjs'
import express from 'express'
import { Chapter, Membership, OneToOneMeeting, Referral, TYFTB, Vertical, Region, User, MemberProfile, Inquiry } from "../../schemas.mjs";
import mongoose from 'mongoose';
import { requireAdmin } from "../../middlewares.mjs";
import admin from "../Auth/firebase.mjs";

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
            .reduce((sum, t) => sum + (t.business_amount ? Number(t.business_amount) : 0), 0);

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

AdminRouter.delete('/user', async (req, res) => {
    try {
        const userId = req.query.userId;
        if (!userId) {
            return res.status(400).json({ error: 'userId query parameter is required' });
        }

        const membership = await Membership.findById(userId).populate('user_id');
        if (!membership || !membership.user_id) {
            return res.status(404).json({ error: 'Membership or user not found' });
        }

        const user = membership.user_id;

        await User.findByIdAndDelete(user._id);

        if (user.user_id) {
            try {
                await admin.auth().deleteUser(user.user_id);
            } catch (firebaseErr) {
                if (firebaseErr.code !== 'auth/user-not-found') {
                    throw firebaseErr;
                }
            }
        }

        await Membership.findByIdAndDelete(userId);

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


AdminRouter.put('/change-username', async (req, res) => {
  try {
    const { user_id, new_username } = req.body;
    
    if (!user_id || !new_username) {
      return res.status(400).json({ error: "user_id and new_username are required" });
    }

    if (new_username.length > 50) {
      return res.status(400).json({ error: "Username must be 50 characters or less" });
    }

    // Check if new_username is already taken by another user (case-insensitive)
    const existingUser = await User.findOne({ 
      username: { $regex: new RegExp('^' + new_username + '$', 'i') } 
    });

    if (existingUser && existingUser._id.toString() !== user_id) {
      return res.status(409).json({ error: "Username is already taken by another member" });
    }

    // Update the user
    const updatedUser = await User.findByIdAndUpdate(
      user_id,
      { username: new_username },
      { new: true }
    );

    if (!updatedUser) {
      return res.status(404).json({ error: "User not found" });
    }

    res.status(200).json({ message: "Username successfully updated", user: updatedUser, MemberProfile });
  } catch (error) {
    console.error("Error changing username:", error);
    res.status(500).json({ error: "Internal server error" });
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
