import admin from "../pages/Auth/firebase.mjs";
import { User } from "../schemas.mjs";

const OBJECT_ID_HEX_REGEX = /^[a-fA-F0-9]{24}$/;

/**
 * Sends a push notification to multiple users.
 * @param {Array<String|ObjectId>} receiverIds - Array of user ObjectIds or user_ids
 * @param {String} title - Notification title
 * @param {String} body - Notification body
 * @param {Object} data - Additional metadata payload
 */
export const sendPushNotification = async (receiverIds, title, body, data = {}) => {
    try {
        if (!receiverIds || receiverIds.length === 0) return;

        // Partition receiverIds into valid 24-hex ObjectIds vs Firebase UID strings to avoid CastError
        const objectIds = [];
        const uidStrings = [];

        for (const id of receiverIds) {
            if (id === null || id === undefined) continue;
            if (typeof id === 'object' && id._bsontype === 'ObjectId') {
                objectIds.push(id);
                continue;
            }
            const str = String(id).trim();
            if (!str) continue;
            if (OBJECT_ID_HEX_REGEX.test(str)) {
                objectIds.push(str);
            } else {
                uidStrings.push(str);
            }
        }

        const orConditions = [];
        if (objectIds.length > 0) orConditions.push({ _id: { $in: objectIds } });
        if (uidStrings.length > 0) orConditions.push({ user_id: { $in: uidStrings } });
        if (orConditions.length === 0) return;

        const idQuery = orConditions.length === 1 ? orConditions[0] : { $or: orConditions };
        const users = await User.find({ ...idQuery, status: { $ne: false } })
            .select('_id fcmTokens')
            .lean();

        const tokenSet = new Set();
        for (const user of users) {
            if (Array.isArray(user.fcmTokens) && user.fcmTokens.length > 0) {
                for (const token of user.fcmTokens) {
                    if (typeof token === 'string' && token.trim()) {
                        tokenSet.add(token);
                    }
                }
            }
        }
        const allTokens = Array.from(tokenSet);

        if (allTokens.length === 0) {
            console.log("[FCM] Skipped push — no tokens found", {
                receivers: receiverIds.length,
                usersMatched: users.length,
                title,
            });
            return { usersMatched: users.length, tokenCount: 0, successCount: 0, failureCount: 0, errorCodes: {} };
        }

        // Sanitize data payload for FCM: all keys and values MUST be strings
        const sanitizedData = {};
        if (data && typeof data === 'object') {
            for (const [key, val] of Object.entries(data)) {
                if (val !== undefined && val !== null) {
                    sanitizedData[String(key)] = typeof val === 'object' ? JSON.stringify(val) : String(val);
                }
            }
        }

        // Firebase sendEachForMulticast accepts up to 500 tokens per batch
        const BATCH_SIZE = 500;
        const invalidTokens = [];
        let totalSuccess = 0;
        let totalFailure = 0;
        const errorCodes = {};

        for (let i = 0; i < allTokens.length; i += BATCH_SIZE) {
            const tokenBatch = allTokens.slice(i, i + BATCH_SIZE);
            
            const message = {
                notification: {
                    title,
                    body
                },
                android: {
                    priority: 'high',
                    notification: {
                        channelId: 'sib_notifications_v1',
                        icon: 'ic_stat_notification',
                        color: '#d97706',
                        sound: 'default',
                        defaultSound: true,
                        defaultVibrateTimings: true
                        // NOTE: Do NOT set clickAction: 'FCM_PLUGIN_ACTIVITY' so Capacitor routes directly to MainActivity.
                        // NOTE: Do NOT set a static tag so Android does not collapse/overwrite subsequent notifications.
                    }
                },
                ...(Object.keys(sanitizedData).length > 0 ? { data: sanitizedData } : {}),
                apns: {
                    headers: {
                        'apns-priority': '10'
                    },
                    payload: {
                        aps: {
                            sound: 'default',
                            badge: 1,
                            category: sanitizedData.action || 'GENERAL'
                        }
                    }
                },
                tokens: tokenBatch
            };

            const response = await admin.messaging().sendEachForMulticast(message);
            totalSuccess += response.successCount || 0;
            totalFailure += response.failureCount || 0;
            
            if (response.failureCount > 0) {
                response.responses.forEach((resp, idx) => {
                    if (!resp.success) {
                        const errorCode = resp.error?.code || 'unknown';
                        errorCodes[errorCode] = (errorCodes[errorCode] || 0) + 1;
                        // Identify invalid/expired tokens to remove from DB
                        if (
                            errorCode === 'messaging/invalid-registration-token' ||
                            errorCode === 'messaging/registration-token-not-registered'
                        ) {
                            invalidTokens.push(tokenBatch[idx]);
                        }
                    }
                });
            }
        }

        console.log("[FCM] Multicast complete", {
            title,
            usersMatched: users.length,
            tokenCount: allTokens.length,
            successCount: totalSuccess,
            failureCount: totalFailure,
            ...(totalFailure > 0 ? { errorCodes } : {}),
        });

        // Cleanup invalid tokens from database in a single updateMany query
        if (invalidTokens.length > 0) {
            await User.updateMany(
                { fcmTokens: { $in: invalidTokens } },
                { $pull: { fcmTokens: { $in: invalidTokens } } }
            );
        }
        return { usersMatched: users.length, tokenCount: allTokens.length, successCount: totalSuccess, failureCount: totalFailure, errorCodes };
    } catch (error) {
        console.error("Error sending push notification:", error);
    }
};
