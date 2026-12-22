import express from "express";
import { 
    Membership, 
    Attendance, 
    OneToOneMeeting, 
    Referral, 
    TYFTB,
    Meeting,
    MemberProfile,
    EarnedBadge
} from "../../schemas.mjs";
import { requireAdmin } from "../../middlewares.mjs";
import { 
    ensureAllPastMonthlyBadgesAwarded, 
    calculateAndAwardMonthlyBadges 
} from "../../utils/cronJobs.mjs";

const router = express.Router();

router.get("/leaderboard", async (req, res) => {
    try {
        const chapterId = req.chapter._id;

        // 1. Get all active members in the chapter
        const memberships = await Membership.find({ 
            chapter_id: chapterId, 
            membership_status: true 
        }).populate('user_id', 'username').lean();

        // Filter out dangling memberships where the user was deleted
        const validMemberships = memberships.filter(m => m.user_id && m.user_id._id);

        if (!validMemberships.length) {
            return res.status(200).json([]);
        }

        const userIds = validMemberships.map(m => m.user_id._id);

        // Fetch MemberProfiles for avatars and profile IDs
        const profiles = await MemberProfile.find({ user_id: { $in: userIds } }, '_id user_id profile_image_url company_name').lean();
        const profileMap = {};
        profiles.forEach(p => {
            profileMap[p.user_id.toString()] = {
                profile_id: p._id.toString(),
                avatar: p.profile_image_url,
                company_name: p.company_name
            };
        });

        // Fetch historically earned badges
        const historicalBadges = await EarnedBadge.find({ user_id: { $in: userIds }, chapter_id: chapterId }).lean();
        const badgesMap = {};
        historicalBadges.forEach(b => {
            const uId = b.user_id.toString();
            if(!badgesMap[uId]) badgesMap[uId] = [];
            badgesMap[uId].push(b.badge_type);
        });

        // Current month bounds for filtering
        const startOfMonth = new Date();
        startOfMonth.setDate(1);
        startOfMonth.setHours(0, 0, 0, 0);

        const endOfMonth = new Date(startOfMonth);
        endOfMonth.setMonth(endOfMonth.getMonth() + 1);

        // 2. Fetch stats using parallel Promise.all for incredible speed
        const [
            attendances,
            m2ms,
            referrals,
            tyfcbs,
            totalMeetings
        ] = await Promise.all([
            // Attendance
            Attendance.aggregate([
                { 
                    $match: { 
                        user_id: { $in: userIds }, 
                        attendance_status: { $regex: /^present$/i }, 
                        $or: [
                            { date: { $gte: startOfMonth, $lt: endOfMonth } },
                            { createdAt: { $gte: startOfMonth, $lt: endOfMonth } }
                        ]
                    } 
                },
                { $group: { _id: "$user_id", count: { $sum: 1 } } }
            ]),
            // M2M (Both members get points)
            OneToOneMeeting.aggregate([
                { 
                    $match: { 
                        $or: [
                            { meeting_date: { $gte: startOfMonth, $lt: endOfMonth } },
                            { createdAt: { $gte: startOfMonth, $lt: endOfMonth } }
                        ]
                    } 
                },
                { $project: { members: ["$member1_id", "$member2_id"] } },
                { $unwind: "$members" },
                { $match: { members: { $in: userIds } } },
                { $group: { _id: "$members", count: { $sum: 1 } } }
            ]),
            // Referrals (Given by referrer)
            Referral.aggregate([
                { 
                    $match: { 
                        referrer_id: { $in: userIds }, 
                        $or: [
                            { created_at: { $gte: startOfMonth, $lt: endOfMonth } },
                            { createdAt: { $gte: startOfMonth, $lt: endOfMonth } }
                        ]
                    } 
                },
                { $group: { _id: "$referrer_id", count: { $sum: 1 } } }
            ]),
            // TYFTB
            TYFTB.aggregate([
                { 
                    $match: { 
                        payer_id: { $in: userIds }, 
                        $or: [
                            { created_at: { $gte: startOfMonth, $lt: endOfMonth } },
                            { createdAt: { $gte: startOfMonth, $lt: endOfMonth } }
                        ]
                    } 
                },
                { $group: { _id: "$payer_id", count: { $sum: 1 } } }
            ]),
            // Total meetings for attendance logic (for current month)
            Meeting.countDocuments({ 
                chapter_id: chapterId, 
                $or: [
                    { meeting_date: { $gte: startOfMonth, $lt: endOfMonth } },
                    { createdAt: { $gte: startOfMonth, $lt: endOfMonth } }
                ]
            })
        ]);

        // Helper to convert aggregation array to map
        const toMap = (arr) => {
            const map = {};
            arr.forEach(item => {
                map[item._id.toString()] = item.count;
            });
            return map;
        };

        const attMap = toMap(attendances);
        const m2mMap = toMap(m2ms);
        const refMap = toMap(referrals);
        const tybMap = toMap(tyfcbs);

        // 3. Calculate points for each user
        let leaderboard = validMemberships.map(m => {
            const uIdStr = m.user_id._id.toString();
            const attCount = attMap[uIdStr] || 0;
            const m2mCount = m2mMap[uIdStr] || 0;
            const refCount = refMap[uIdStr] || 0;
            const tybCount = tybMap[uIdStr] || 0;

            const points = (m2mCount * 10) + (refCount * 20) + (tybCount * 30) + (attCount * 50);

            const profileInfo = profileMap[uIdStr] || {};

            return {
                id: profileInfo.profile_id || uIdStr,
                user_id: uIdStr,
                name: m.user_id.username,
                avatar: profileInfo.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(m.user_id.username)}&background=random`,
                company: profileInfo.company_name || req.chapter?.chapter_name || "SIB Member",
                points,
                stats: {
                    attendance: attCount,
                    m2m: m2mCount,
                    referrals: refCount,
                    tyfcb: tybCount
                },
                badges: badgesMap[uIdStr] || []
            };
        });

        // 4. Sort by points descending
        leaderboard.sort((a, b) => b.points - a.points);
        
        // Apply ranks
        leaderboard.forEach((user, index) => {
            user.rank = index + 1;
        });

        res.set('Cache-Control', 'private, max-age=30');
        res.status(200).json(leaderboard);
    } catch (err) {
        console.error("Gamification Error:", err);
        res.status(500).json({ error: "Failed to calculate gamification stats" });
    }
});

router.get("/past-leaders", async (req, res) => {
    try {
        const chapterId = req.chapter._id;

        // Find all badges for this chapter that are 'month_winner' or 'runner_up'
        const badges = await EarnedBadge.find({ 
            chapter_id: chapterId,
            badge_type: { $in: ['month_winner', 'runner_up', 'highest_referral', 'highest_tyb', 'highest_m2m', 'full_attendance'] }
        })
        .populate('user_id', 'username')
        .sort({ year: -1, month: -1, badge_type: 1 })
        .lean(); // m comes before r, so month_winner comes first

        // Get user profiles for avatars
        const userIds = badges.map(b => b.user_id?._id).filter(id => id);
        const profiles = await MemberProfile.find({ user_id: { $in: userIds } }, 'user_id profile_image_url company_name').lean();
        
        const profileMap = {};
        profiles.forEach(p => {
            profileMap[p.user_id.toString()] = {
                avatar: p.profile_image_url,
                company_name: p.company_name
            };
        });

        // Group by year and month
        const grouped = [];
        
        badges.forEach(b => {
            if (!b.user_id) return; // Skip if user deleted
            
            let yearGroup = grouped.find(g => g.year === b.year);
            if (!yearGroup) {
                yearGroup = { year: b.year, months: [] };
                grouped.push(yearGroup);
            }
            
            let monthGroup = yearGroup.months.find(m => m.month === b.month);
            if (!monthGroup) {
                monthGroup = { month: b.month, winners: [] };
                yearGroup.months.push(monthGroup);
            }
            
            const pInfo = profileMap[b.user_id._id.toString()] || {};
            
            monthGroup.winners.push({
                user_id: b.user_id._id,
                name: b.user_id.username,
                avatar: pInfo.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(b.user_id.username)}&background=random`,
                company: pInfo.company_name || req.chapter?.chapter_name || "SIB Member",
                badge_type: b.badge_type
            });
        });

        res.set('Cache-Control', 'private, max-age=300');
        res.status(200).json(grouped);

    } catch (err) {
        console.error("Past Leaders Error:", err);
        res.status(500).json({ error: "Failed to fetch past leaders" });
    }
});

router.get("/my-badges", async (req, res) => {
    try {
        const userId = req.userid;
        const badges = await EarnedBadge.find({ user_id: userId }).sort({ awarded_at: -1 }).lean();
        res.status(200).json(badges);
    } catch (err) {
        console.error("My Badges Error:", err);
        res.status(500).json({ error: "Failed to fetch badges" });
    }
});

router.get("/user-badges/:id", async (req, res) => {
    try {
        const userId = req.params.id; // User Object ID
        const badges = await EarnedBadge.find({ user_id: userId }).sort({ awarded_at: -1 }).lean();
        res.status(200).json(badges);
    } catch (err) {
        console.error("User Badges Error:", err);
        res.status(500).json({ error: "Failed to fetch user badges" });
    }
});

router.get("/test-award-badges", (_req, res) => {
    res.set("Allow", "POST").status(405).json({
        error: "Method Not Allowed. Use POST /gamification/test-award-badges."
    });
});

router.post("/test-award-badges", requireAdmin, async (req, res) => {
    try {
        const rawYear = req.body?.year ?? req.query?.year;
        const rawMonth = req.body?.month ?? req.query?.month;
        const rawForce = req.body?.force ?? req.query?.force;

        const hasYear = rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== "";
        const hasMonth = rawMonth !== undefined && rawMonth !== null && String(rawMonth).trim() !== "";

        if (hasYear !== hasMonth) {
            return res.status(400).json({ error: "Both year and month must be provided together." });
        }

        const isForce = rawForce === true || rawForce === "true";
        let result;

        if (hasYear && hasMonth) {
            const yearStr = String(rawYear).trim();
            const monthStr = String(rawMonth).trim();
            if (!/^\d+$/.test(yearStr) || !/^\d+$/.test(monthStr)) {
                return res.status(400).json({ error: "year and month must be valid integers." });
            }

            const parsedYear = Number(yearStr);
            const parsedMonth = Number(monthStr);

            if (!Number.isInteger(parsedYear) || parsedYear < 2020 || parsedYear > 2100) {
                return res.status(400).json({ error: "year must be an integer between 2020 and 2100." });
            }
            if (!Number.isInteger(parsedMonth) || parsedMonth < 1 || parsedMonth > 12) {
                return res.status(400).json({ error: "month must be an integer between 1 and 12." });
            }

            result = await calculateAndAwardMonthlyBadges(parsedYear, parsedMonth, false, isForce);
        } else {
            result = await ensureAllPastMonthlyBadgesAwarded(isForce);
        }

        res.status(200).json({ 
            message: "Badges calculation completed successfully!", 
            data: result 
        });
    } catch (err) {
        console.error("Test Award Badges Error:", err);
        res.status(500).json({ error: "Failed to award badges", details: err.message });
    }
});

export default router;
