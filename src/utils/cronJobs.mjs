import { autoUpdateMeetingStatuses } from './meetingStatusHelper.mjs';
import { getIstParts } from './httpHelpers.mjs';
import cron from 'node-cron';
import { 
    MemberProfile, User, Chapter, Membership, Attendance, 
    OneToOneMeeting, Referral, TYFTB, Meeting, EarnedBadge 
} from '../schemas.mjs';
import { sendPushNotification } from './fcmHelper.mjs';

export const calculateAndAwardMonthlyBadges = async (targetYearParam, targetMonthParam, sendNotifications = true, force = false) => {
    try {
        let startOfMonth, endOfMonth, targetMonth, targetYear;

        if (targetYearParam && targetMonthParam) {
            targetYear = Number(targetYearParam);
            targetMonth = Number(targetMonthParam); // 1-12
            startOfMonth = new Date(Date.UTC(targetYear, targetMonth - 1, 1, 0, 0, 0, 0) - 5.5 * 60 * 60 * 1000);
            endOfMonth = new Date(Date.UTC(targetYear, targetMonth, 1, 0, 0, 0, 0) - 5.5 * 60 * 60 * 1000);
        } else {
            // Target the previous month in IST by default
            const istNow = getIstParts(new Date());
            endOfMonth = new Date(Date.UTC(istNow.year, istNow.month, 1, 0, 0, 0, 0) - 5.5 * 60 * 60 * 1000);
            startOfMonth = new Date(Date.UTC(istNow.year, istNow.month - 1, 1, 0, 0, 0, 0) - 5.5 * 60 * 60 * 1000);
            const prevIst = getIstParts(startOfMonth);
            targetMonth = prevIst.month1;
            targetYear = prevIst.year;
        }
        
        const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
        const monthName = monthNames[targetMonth - 1];

        console.log(`Running monthly badge award job for ${monthName} ${targetYear} (force: ${force})...`);

        const chapters = await Chapter.find({ chapter_status: true }).lean();
        const summaryResults = [];
        const deletedForForce = new Set();
        
        for (const chapter of chapters) {
            const memberships = await Membership.find({ 
                chapter_id: chapter._id, 
                membership_status: true 
            }).populate('user_id', 'username').lean();

            const validMemberships = memberships.filter(m => m.user_id && m.user_id._id);
            if (!validMemberships.length) continue;

            if (force && !deletedForForce.has(`${targetYear}-${targetMonth}`)) {
                const delRes = await EarnedBadge.deleteMany({ year: targetYear, month: targetMonth });
                console.log(`[Gamification] Force recalculation: deleted ${delRes.deletedCount} existing badges for ${monthName} ${targetYear}.`);
                deletedForForce.add(`${targetYear}-${targetMonth}`);
            }

            const userIds = validMemberships.map(m => m.user_id._id);

            const [
                attendances,
                m2ms,
                referrals,
                tyfcbs,
                totalMeetings
            ] = await Promise.all([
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
                Meeting.countDocuments({ 
                    chapter_id: chapter._id, 
                    $or: [
                        { meeting_date: { $gte: startOfMonth, $lt: endOfMonth } },
                        { createdAt: { $gte: startOfMonth, $lt: endOfMonth } }
                    ]
                })
            ]);

            const toMap = (arr) => {
                const map = {};
                arr.forEach(item => { map[item._id.toString()] = item.count; });
                return map;
            };

            const attMap = toMap(attendances);
            const m2mMap = toMap(m2ms);
            const refMap = toMap(referrals);
            const tybMap = toMap(tyfcbs);

            let leaderboard = memberships.map(m => {
                const uIdStr = m.user_id._id.toString();
                const attCount = attMap[uIdStr] || 0;
                const m2mCount = m2mMap[uIdStr] || 0;
                const refCount = refMap[uIdStr] || 0;
                const tybCount = tybMap[uIdStr] || 0;
                const points = (m2mCount * 10) + (refCount * 20) + (tybCount * 30) + (attCount * 50);

                return {
                    user_id: m.user_id._id,
                    username: m.user_id.username,
                    points,
                    stats: { attendance: attCount, m2m: m2mCount, referrals: refCount, tyfcb: tybCount },
                    earnedBadges: [] // To be awarded
                };
            });

            // Filter out 0 points to prevent rewarding inactive users
            leaderboard = leaderboard.filter(u => u.points > 0);
            leaderboard.sort((a, b) => b.points - a.points);
            
            if (leaderboard.length === 0) {
                summaryResults.push({
                    chapter_id: chapter._id,
                    chapter_name: chapter.chapter_name,
                    activeParticipants: 0,
                    badgesAwarded: []
                });
                continue;
            }

            const maxRef = Math.max(...leaderboard.map(u => u.stats.referrals), 0);
            const maxM2M = Math.max(...leaderboard.map(u => u.stats.m2m), 0);
            const maxTyb = Math.max(...leaderboard.map(u => u.stats.tyfcb), 0);

            // Determine winners
            leaderboard.forEach((user, index) => {
                if (index === 0) user.earnedBadges.push('month_winner');
                if (index === 1) user.earnedBadges.push('runner_up');
                
                if (user.stats.referrals === maxRef && maxRef > 0) user.earnedBadges.push('highest_referral');
                if (user.stats.m2m === maxM2M && maxM2M > 0) user.earnedBadges.push('highest_m2m');
                if (user.stats.tyfcb === maxTyb && maxTyb > 0) user.earnedBadges.push('highest_tyb');
                if (totalMeetings > 0 && user.stats.attendance > 0 && user.stats.attendance >= totalMeetings) user.earnedBadges.push('full_attendance');
            });

            // Save to DB and prepare Push Notifications
            const notificationsToSend = [];

            for (const user of leaderboard) {
                if (user.earnedBadges.length > 0) {
                    for (const badgeType of user.earnedBadges) {
                        // Check if already awarded (idempotency)
                        const existing = await EarnedBadge.findOne({ user_id: user.user_id, badge_type: badgeType, month: targetMonth, year: targetYear });
                        if (!existing) {
                            await EarnedBadge.create({
                                user_id: user.user_id,
                                chapter_id: chapter._id,
                                badge_type: badgeType,
                                month: targetMonth,
                                year: targetYear
                            });
                        }
                    }

                    // Push Notification for the user
                    let mainBadge = user.earnedBadges[0];
                    let badgeLabel = "";
                    if (mainBadge === 'month_winner') badgeLabel = "Month Winner";
                    else if (mainBadge === 'runner_up') badgeLabel = "Runner Up";
                    else if (mainBadge === 'highest_referral') badgeLabel = "Highest Referrals";
                    else if (mainBadge === 'highest_tyb') badgeLabel = "Highest TYB";
                    else if (mainBadge === 'highest_m2m') badgeLabel = "Highest M2M";
                    else if (mainBadge === 'full_attendance') badgeLabel = "Full Attendance";

                    let bodyText = `🏆 Congratulations! You've earned the ${badgeLabel} badge for ${monthName}.`;
                    if (user.earnedBadges.length > 1) {
                        bodyText = `🏆 Congratulations! You've earned the ${badgeLabel} and ${user.earnedBadges.length - 1} other badges for ${monthName}.`;
                    }
                    bodyText += " Tap to view your badges in your profile.";

                    notificationsToSend.push({
                        userId: user.user_id.toString(),
                        title: "New Badge Earned! 🎖️",
                        body: bodyText
                    });
                }
            }

            summaryResults.push({
                chapter_id: chapter._id,
                chapter_name: chapter.chapter_name,
                totalMeetings,
                activeParticipants: leaderboard.length,
                leaderboard: leaderboard.map(u => ({
                    user_id: u.user_id,
                    username: u.username,
                    points: u.points,
                    stats: u.stats,
                    earnedBadges: u.earnedBadges
                }))
            });

            // Send Push Notifications in parallel (only if sendNotifications is true)
            if (sendNotifications && notificationsToSend.length > 0) {
                await Promise.all(notificationsToSend.map(n => 
                    sendPushNotification([n.userId], n.title, n.body, { action: "OPEN_PROFILE_BADGES" })
                ));
            }
        }

        console.log(`Monthly badge calculation for ${monthName} ${targetYear} completed.`);
        return {
            month: targetMonth,
            monthName,
            year: targetYear,
            chapters: summaryResults
        };
    } catch (error) {
        console.error("Error in calculateAndAwardMonthlyBadges:", error);
        return { error: error.message };
    }
};

let isAwardingInProgress = false;

export const ensureAllPastMonthlyBadgesAwarded = async (force = false) => {
    if (isAwardingInProgress) {
        console.log("Badge award calculation already in progress, skipping duplicate call.");
        return [];
    }
    isAwardingInProgress = true;
    try {
        const now = new Date();
        const currentYear = now.getFullYear();
        const currentMonth = now.getMonth() + 1; // 1-12

        // Start checking from July 2026 (when gamification launched)
        let checkYear = 2026;
        let checkMonth = 7;
        const awardedMonths = [];

        while (
            checkYear < currentYear || 
            (checkYear === currentYear && checkMonth < currentMonth)
        ) {
            // Check if any badges exist for this month and year
            const exists = await EarnedBadge.exists({ year: checkYear, month: checkMonth });
            if (!exists || force) {
                const isImmediatePrevious = (
                    (checkYear === currentYear && checkMonth === currentMonth - 1) ||
                    (checkYear === currentYear - 1 && currentMonth === 1 && checkMonth === 12)
                );

                console.log(`[Gamification Backfill] Awarding badges for month: ${checkMonth}/${checkYear} (force: ${force})...`);
                const res = await calculateAndAwardMonthlyBadges(checkYear, checkMonth, isImmediatePrevious, force);
                awardedMonths.push({ month: `${checkMonth}/${checkYear}`, result: res });
            }

            checkMonth++;
            if (checkMonth > 12) {
                checkMonth = 1;
                checkYear++;
            }
        }

        return awardedMonths;
    } catch (err) {
        console.error("Error in ensureAllPastMonthlyBadgesAwarded:", err);
        return [];
    } finally {
        isAwardingInProgress = false;
    }
};

export const manuallyTriggerBadgeAwards = async (year, month) => {
    if (year && month) {
        return await calculateAndAwardMonthlyBadges(Number(year), Number(month), false);
    }
    return await ensureAllPastMonthlyBadgesAwarded();
};

export const runDailyCelebrationsPush = async () => {
    try {
        console.log("Running daily celebrations check for push notifications...");

        const istNow = getIstParts(new Date());
        const currentMonth = istNow.month;
        const currentDay = istNow.day;
        const isFeb28NonLeap = currentMonth === 1 && currentDay === 28 && !((istNow.year % 4 === 0 && istNow.year % 100 !== 0) || istNow.year % 400 === 0);

        const pipeline = [
            {
                $match: {
                    $or: [
                        { dob: { $ne: null } },
                        { wedding_date: { $ne: null } }
                    ]
                }
            },
            {
                $lookup: {
                    from: 'users',
                    localField: 'user_id',
                    foreignField: '_id',
                    as: 'user'
                }
            },
            { $unwind: { path: '$user', preserveNullAndEmptyArrays: false } },
            { $match: { 'user.status': true } },
            {
                $project: {
                    memberName: { $ifNull: ["$display_name", "$user.username"] },
                    dob: 1,
                    wedding_date: 1
                }
            }
        ];

        const profiles = await MemberProfile.aggregate(pipeline);

        let todaysCelebrantsCount = 0;
        let sampleCelebrant = null;
        let sampleCelebrantType = null;

        const matchesToday = (rawDate) => {
            const parts = getIstParts(rawDate);
            if (!parts) return false;
            if (parts.month === currentMonth && parts.day === currentDay) return true;
            if (isFeb28NonLeap && parts.month === 1 && parts.day === 29) return true;
            return false;
        };

        profiles.forEach(p => {
            let hasCelebrationToday = false;
            let currentType = null;

            if (p.dob && matchesToday(p.dob)) {
                hasCelebrationToday = true;
                currentType = 'birthday';
            }

            if (p.wedding_date && matchesToday(p.wedding_date)) {
                hasCelebrationToday = true;
                currentType = 'wedding anniversary';
            }

            if (hasCelebrationToday) {
                todaysCelebrantsCount++;
                if (!sampleCelebrant) {
                    sampleCelebrant = p.memberName || "A member";
                    sampleCelebrantType = currentType;
                }
            }
        });

        if (todaysCelebrantsCount > 0) {
            console.log(`Found ${todaysCelebrantsCount} celebrant(s) today. Preparing push notification blast.`);

            const allUsers = await User.find({ status: true }, '_id').lean();
            const allUserIds = allUsers.map(u => u._id);

            const title = "Special Celebrations Today";
            const body = todaysCelebrantsCount === 1
                ? `It is ${sampleCelebrant}'s ${sampleCelebrantType} today. Tap here to send a warm wish.`
                : `It is ${sampleCelebrant}'s ${sampleCelebrantType} and ${todaysCelebrantsCount - 1} other member(s) are celebrating today. Tap to send your wishes.`;

            await sendPushNotification(allUserIds, title, body, { action: "OPEN_WALL_OF_WISHES" });
            console.log("Daily celebrations push notification sent.");
            return { celebrants: todaysCelebrantsCount, notified: allUserIds.length };
        }

        console.log("No celebrations today.");
        return { celebrants: 0, notified: 0 };
    } catch (error) {
        console.error("Error running daily celebrations cron job:", error);
        return { error: error.message };
    }
};

const startCronJobs = () => {
    // Run every day at 08:00 AM IST
    cron.schedule('0 8 * * *', async () => {
        await runDailyCelebrationsPush();
    }, {
        timezone: "Asia/Kolkata",
        noOverlap: true
    });

    // Run at 00:01 AM on the 1st of every month IST
    cron.schedule('1 0 1 * *', async () => {
        await ensureAllPastMonthlyBadgesAwarded();
    }, {
        timezone: "Asia/Kolkata",
        noOverlap: true
    });

    // Run every 15 minutes to automatically transition meetings to 'inprogress' and 'completed'
    cron.schedule('*/15 * * * *', async () => {
        try {
            const res = await autoUpdateMeetingStatuses();
            if (res.completedCount > 0 || res.inProgressCount > 0) {
                console.log(`[Meeting Lifecycle] Auto-updated meetings: ${res.completedCount} marked completed, ${res.inProgressCount} in progress.`);
            }
        } catch (error) {
            console.error("Error in automated meeting status cron job:", error);
        }
    }, {
        timezone: "Asia/Kolkata",
        noOverlap: true
    });

    console.log("Cron jobs scheduled.");
};

export default startCronJobs;
