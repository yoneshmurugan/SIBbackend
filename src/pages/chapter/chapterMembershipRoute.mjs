import express from 'express';
import mongoose from 'mongoose';
import { Membership, Chapter, User, MemberProfile } from '../../schemas.mjs';
import { handleValidationErrors, mapNamesToIds, requireAdmin } from '../../middlewares.mjs'
import { getNextIdno } from '../../utils/counter.mjs';
import { cleanSearchString, escapeRegex, sendSafeError } from '../../utils/httpHelpers.mjs';
import {
  idValidation,
  createMembershipValidation,
  updateMembershipValidation
} from '../../validators.mjs';

const router = express.Router();

router.post(
  '/createmembership',
  createMembershipValidation,
  handleValidationErrors,
  mapNamesToIds,
  async (req, res) => {
    try {

      req.body.chapter_id = req.chapter._id;

      let newUserId = req.body.user_id;
      if (!newUserId && req.body.username) {
        const newUser = await User.findOne({ username: req.body.username });
        if (!newUser) {
          return res.status(404).json({ error: "Target user for membership not found." });
        }
        newUserId = newUser._id;
        req.body.user_id = newUserId;
      }

      if (!req.body.user_id || !req.body.chapter_id) {
        return res.status(400).json({ message: 'Both valid user_id and chapter_id are required.' });
      }
      const membership = new Membership(req.body);
      membership.idno = await getNextIdno();
      const saved = await membership.save();
      await Chapter.updateOne({ _id: req.body.chapter_id }, { $inc: { current_member_count: 1 } }).catch(() => null);
      if (req.chapter?.region_id) {
        await MemberProfile.findOneAndUpdate(
          { user_id: saved.user_id },
          {
            $setOnInsert: {
              user_id: saved.user_id,
              chapter_id: req.body.chapter_id,
              region_id: req.chapter.region_id,
            }
          },
          { upsert: true, setDefaultsOnInsert: true }
        ).catch(() => null);
      }
      return res.status(201).json(saved);

    } catch (err) {
      return sendSafeError(res, err, 'Failed to create membership');
    }
  }
);

router.post(
  '/createpresident',
  createMembershipValidation,
  handleValidationErrors,
  mapNamesToIds,
  async (req, res) => {
    try {
      let newUserId = req.body.user_id;
      if (!newUserId && req.body.username) {
        const newUser = await User.findOne({ username: req.body.username });
        if (!newUser) {
          return res.status(404).json({ error: "Target user for membership not found." });
        }
        newUserId = newUser._id;
        req.body.user_id = newUserId;
      }

      if (!req.body.user_id || !req.body.chapter_id) {
        return res.status(400).json({ message: 'Both valid user_id and chapter_id are required.' });
      }

      const membership = new Membership(req.body);
      membership.idno = await getNextIdno();
      const saved = await membership.save();
      await Chapter.updateOne({ _id: req.body.chapter_id }, { $inc: { current_member_count: 1 } }).catch(() => null);
      const targetChapter = await Chapter.findById(req.body.chapter_id).select('_id region_id').lean().catch(() => null);
      if (targetChapter?.region_id) {
        await MemberProfile.findOneAndUpdate(
          { user_id: saved.user_id },
          {
            $setOnInsert: {
              user_id: saved.user_id,
              chapter_id: targetChapter._id,
              region_id: targetChapter.region_id,
            }
          },
          { upsert: true, setDefaultsOnInsert: true }
        ).catch(() => null);
      }
      return res.status(201).json(saved);

    } catch (err) {
      return sendSafeError(res, err, 'Failed to create membership');
    }
  }
);

router.get('/getallmemberships', async (req, res) => {
  try {
    const chapterid = req.query.chapter_id || (req.chapter && req.chapter._id);
    const matchStage = chapterid
      ? { $match: { chapter_id: new mongoose.Types.ObjectId(chapterid) } }
      : {};
    const pipeline = [
      ...(chapterid ? [matchStage] : []),
      { $sort: { createdAt: -1 } },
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
        $lookup: {
          from: 'profiles',
          localField: 'user_id',
          foreignField: 'user_id',
          as: 'profile'
        }
      },
      { $unwind: { path: '$profile', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          role: 1,
          membership_status: 1,
          join_date: 1,
          renewal_date: 1,
          termination_date: 1,
          termination_reason: 1,
          createdAt: 1,
          updatedAt: 1,
          display_name: '$profile.display_name',
          company_phone: '$profile.company_phone',
          user: { _id: 1, username: 1, name: 1, email: 1, phone_number: 1, last_signed_in: 1 },
          chapter: { _id: 1, chapter_name: 1, chapter_code: 1 }
        }
      }
    ];
    const docs = await Membership.aggregate(pipeline);
    res.status(200).json(docs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/findmember/:username', async (req, res) => {
  try {
    const { username } = req.params;
    const cleanName = cleanSearchString(username, 64);
    if (!cleanName) return res.status(400).json({ error: "Username is required" });
    const escaped = escapeRegex(cleanName);

    const user = await User.findOne({
      $or: [
        { username: new RegExp(`^${escaped}$`, 'i') },
        { name: new RegExp(`^${escaped}$`, 'i') }
      ]
    }).lean();

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const membership = await Membership.findOne({ user_id: user._id })
      .populate('chapter_id')
      .lean();

    const profile = await MemberProfile.findOne({ user_id: user._id }).lean();
    const chapter = membership?.chapter_id;

    return res.status(200).json({
      user_id: user._id,
      username: user.username,
      name: user.name,
      display_name: profile?.display_name || user.name || user.username,
      company_phone: profile?.company_phone || user.phone_number,
      chapter_id: chapter?._id ? chapter._id.toString() : null,
      chapter_name: chapter?.chapter_name || null,
      chapter_code: chapter?.chapter_code || null
    });
  } catch (err) {
    console.error("findmember error:", err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/getmembershipbyid/:id', idValidation, handleValidationErrors, async (req, res) => {
  try {
    const [doc] = await Membership.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(req.params.id) } },
      {
        $lookup: { from: 'users', localField: 'user_id', foreignField: '_id', as: 'user' }
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $lookup: { from: 'chapters', localField: 'chapter_id', foreignField: '_id', as: 'chapter' }
      },
      { $unwind: { path: '$chapter', preserveNullAndEmptyArrays: true } },
      {
        $lookup: { from: 'profiles', localField: 'user_id', foreignField: 'user_id', as: 'profile' }
      },
      { $unwind: { path: '$profile', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          role: 1,
          membership_status: 1,
          join_date: 1,
          renewal_date: 1,
          termination_date: 1,
          termination_reason: 1,
          createdAt: 1,
          updatedAt: 1,
          display_name: '$profile.display_name',
          company_phone: '$profile.company_phone',
          user: { _id: 1, username: 1, name: 1, email: 1, phone_number: 1 },
          chapter: { _id: 1, chapter_name: 1, chapter_code: 1 }
        }
      }
    ]);
    if (!doc) return res.status(404).json({ message: 'Membership not found' });
    res.status(200).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put(
  '/updatemembershipbyid/:id',
  updateMembershipValidation,
  handleValidationErrors,
  mapNamesToIds,
  async (req, res) => {
    try {
      const updated = await Membership.findByIdAndUpdate(
        req.params.id,
        req.body,
        { new: true, runValidators: true }
      );
      if (!updated || updated.matchedCount === 0)
        return res.status(404).json({ message: 'Membership not found' });
      res.status(200).json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

router.put(
  '/updatemembershipbyids',
  async (req, res) => {
    try {
      const ids = req.body.ids;
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'ids must be a non-empty array' });
      }
      const renewal_date = req.body.renewal_date;
      if (!renewal_date) {
        return res.status(400).json({ message: 'renewal_date is required' });
      }
      const updated = await Membership.updateMany(
        { _id: { $in: ids } },
        req.body,
        { new: true, runValidators: true }
      );
      if (!updated || updated.matchedCount === 0)
        return res.status(404).json({ message: 'Membership not found' });
      res.status(200).json(updated);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

router.delete('/deletemembershipbyid/:id', idValidation, handleValidationErrors, async (req, res) => {
  try {
    const deleted = await Membership.findByIdAndDelete(req.params.id);
    if (!deleted)
      return res.status(404).json({ message: 'Membership not found' });
    res.status(200).json({ message: 'Membership deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/setidno', requireAdmin, async (req, res) => {
  try {
    const memberships = await Membership.find({ $or: [{ idno: { $exists: false } }, { idno: null }, { idno: '' }] }).sort({ createdAt: 1 });
    let updatedCount = 0;
    for (const membership of memberships) {
      membership.idno = await getNextIdno();
      await membership.save();
      updatedCount += 1;
    }
    res.status(200).json({ message: `Updated ${updatedCount} memberships with idno` });
  } catch (err) {
    return sendSafeError(res, err, 'Failed to assign idno');
  }
});

export default router;
