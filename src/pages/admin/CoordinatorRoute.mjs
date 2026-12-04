import express from 'express';
import mongoose from 'mongoose';
import { Chapter, Coordinator } from '../../schemas.mjs';
import { requireAdmin } from '../../middlewares.mjs';

const router = express.Router();

export const DEFAULT_CORE_ROLES = ['President', 'VP', 'Secretary', 'Treasurer'];

const ROLE_ORDER_MAP = {
    President: 1,
    VP: 2,
    Secretary: 3,
    Treasurer: 4
};

const toObjectIdString = (value) => {
    if (typeof value === 'string') return value.trim();
    if (value instanceof mongoose.Types.ObjectId) return value.toString();
    return '';
};

const isValidObjectId = (value) =>
    typeof value === 'string' &&
    /^[a-fA-F0-9]{24}$/.test(value) &&
    mongoose.Types.ObjectId.isValid(value);

const normalizeSeatName = (name) => {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed || trimmed.toLowerCase() === 'not assigned') {
        return 'Not Assigned';
    }
    return trimmed;
};

const requireAdminIfChapterParam = (req, res, next) => {
    if (req.query.chapter_id !== undefined) {
        return requireAdmin(req, res, next);
    }
    return next();
};

async function resolveTargetChapterId(rawChapterId, fallbackChapter) {
    if (rawChapterId !== undefined) {
        const candidateId = toObjectIdString(rawChapterId);
        if (!isValidObjectId(candidateId)) {
            return { status: 400, error: 'Invalid chapter_id' };
        }
        const chapter = await Chapter.findById(candidateId).select('_id');
        if (!chapter) {
            return { status: 404, error: 'Chapter not found' };
        }
        return { chapterId: chapter._id };
    }

    if (!fallbackChapter || !fallbackChapter._id) {
        return { status: 400, error: 'Chapter context is required' };
    }

    const fallbackId = String(fallbackChapter._id);
    if (!isValidObjectId(fallbackId)) {
        return { status: 400, error: 'Invalid chapter_id' };
    }
    const chapter = await Chapter.findById(fallbackId).select('_id');
    if (!chapter) {
        return { status: 404, error: 'Chapter not found' };
    }
    return { chapterId: chapter._id };
}

router.post('/createcoordinators', requireAdmin, async (req, res) => {
    try {
        const { name, role, chapter_id } = req.body || {};
        const normalizedRole = typeof role === 'string' ? role.trim() : '';
        if (!normalizedRole) {
            return res.status(400).json({ error: 'Role is required' });
        }

        const resolved = await resolveTargetChapterId(chapter_id, req.chapter);
        if (resolved.error) {
            return res.status(resolved.status).json({ error: resolved.error });
        }

        const coordinator = new Coordinator({
            name: normalizeSeatName(name),
            role: normalizedRole,
            chapter_id: resolved.chapterId
        });
        await coordinator.save();
        res.status(201).json(coordinator);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.get('/getcoordinators', requireAdminIfChapterParam, async (req, res) => {
    try {
        const resolved = await resolveTargetChapterId(req.query.chapter_id, req.chapter);
        if (resolved.error) {
            return res.status(resolved.status).json({ error: resolved.error });
        }

        const targetChapterId = resolved.chapterId;
        let coordinators = await Coordinator.find({ chapter_id: targetChapterId });

        // If no coordinators exist for this chapter yet, auto-initialize the 4 standard core team roles
        if (coordinators.length === 0) {
            const initialDocs = DEFAULT_CORE_ROLES.map(role => ({
                name: 'Not Assigned',
                role,
                chapter_id: targetChapterId
            }));
            coordinators = await Coordinator.insertMany(initialDocs);
        } else {
            // Check if any standard role is missing and insert it
            const existingRoles = new Set(coordinators.map(c => c.role));
            const missingRoles = DEFAULT_CORE_ROLES.filter(r => !existingRoles.has(r));
            if (missingRoles.length > 0) {
                const newDocs = missingRoles.map(role => ({
                    name: 'Not Assigned',
                    role,
                    chapter_id: targetChapterId
                }));
                const inserted = await Coordinator.insertMany(newDocs);
                coordinators = [...coordinators, ...inserted];
            }
        }

        // Return sorted consistently by standard role order
        coordinators.sort((a, b) => (ROLE_ORDER_MAP[a.role] || 99) - (ROLE_ORDER_MAP[b.role] || 99));

        res.json(coordinators);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

router.put('/updatecoordinatorsbyrole', requireAdmin, async (req, res) => {
    try {
        const { name, role, chapter_id } = req.body || {};
        const normalizedRole = typeof role === 'string' ? role.trim() : '';
        if (!normalizedRole) {
            return res.status(400).json({ error: 'Role is required' });
        }

        const resolved = await resolveTargetChapterId(chapter_id, req.chapter);
        if (resolved.error) {
            return res.status(resolved.status).json({ error: resolved.error });
        }

        const targetChapterId = resolved.chapterId;
        const coordinator = await Coordinator.findOneAndUpdate(
            { chapter_id: targetChapterId, role: normalizedRole },
            {
                $set: {
                    name: normalizeSeatName(name),
                    chapter_id: targetChapterId,
                    role: normalizedRole
                }
            },
            { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
        );
        res.json(coordinator);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

router.delete('/deletecoordinators/:id', requireAdmin, async (req, res) => {
    try {
        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({ error: 'Invalid coordinator id' });
        }
        const coordinator = await Coordinator.findByIdAndDelete(req.params.id);
        if (!coordinator) return res.status(404).json({ error: 'Coordinator not found' });
        res.json({ message: 'Coordinator deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

export default router;
