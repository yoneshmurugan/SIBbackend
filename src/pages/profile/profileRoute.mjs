import express from 'express';
import mongoose from 'mongoose';
import { MemberProfile, User, Chapter, Membership, Vertical } from '../../schemas.mjs';
import { idValidation, createProfileValidation, updateProfileValidation, searchUserValidator } from '../../validators.mjs';
import { handleValidationErrors, mapNamesToIds, mapverticalIds } from '../../middlewares.mjs';
import { cleanSearchString, escapeRegex } from '../../utils/httpHelpers.mjs';
import pageRouter from './profilepagereqiests.mjs';

const router = express.Router();
router.use(pageRouter);

async function ensureMemberProfile({ userId, chapterId, regionId, defaults = {} }) {
  if (!userId || !chapterId || !regionId) return null;
  const insertDoc = {
    ...defaults,
    user_id: userId,
    chapter_id: chapterId,
    region_id: regionId,
  };
  try {
    return await MemberProfile.findOneAndUpdate(
      { user_id: userId },
      { $setOnInsert: insertDoc },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      return MemberProfile.findOne({ user_id: userId });
    }
    throw err;
  }
}

async function fetchPopulatedProfile(userId, chapter) {
  const [doc] = await MemberProfile.aggregate([
    { $match: { user_id: userId } },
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
      $lookup: {
        from: 'chapter_memberships',
        localField: 'user_id',
        foreignField: 'user_id',
        as: 'membership'
      }
    },
    { $unwind: { path: '$membership', preserveNullAndEmptyArrays: true } },
    {
      $lookup: {
        from: 'verticals',
        localField: 'vertical_ids',
        foreignField: '_id',
        as: 'verticals'
      }
    },
    {
      $project: {
        _id: 1,
        display_name: 1,
        profile_image_url: 1,
        company_phone: 1,
        company_email: 1,
        company_address: 1,
        personal_address: 1,
        dob: 1,
        wedding_date: 1,
        blood_group: 1,
        vagai_category: 1,
        kulam_category: 1,
        native_place: 1,
        kuladeivam: 1,
        company_name: 1,
        years_in_business: 1,
        annual_turnover: 1,
        website: 1,
        services: 1,
        ideal_referral: 1,
        bio: 1,
        elevator_pitch_30s: 1,
        why_sib: 1,
        createdAt: 1,
        updatedAt: 1,
        user: { _id: 1, name: 1, email: 1, username: 1 },
        verticals: { vertical_name: 1 },
        membership: {
          idno: 1,
          role: 1,
          join_date: 1,
          renewal_date: 1,
          membership_status: 1
        },
      }
    }
  ]);

  if (!doc) return null;

  doc.vertical_names = doc.verticals ? doc.verticals.map(v => v.vertical_name) : [];
  doc.chaptername = chapter ? chapter.chapter_name : null;
  doc.chapter_code = chapter ? chapter.chapter_code : null;
  return doc;
}

router.post(
  '/createprofile',
  createProfileValidation,
  handleValidationErrors,
  mapNamesToIds,
  mapverticalIds,
  async (req, res) => {
    try {
      if (req.body.vertical_ids && !Array.isArray(req.body.vertical_ids)) {
        req.body.vertical_ids = [req.body.vertical_ids];
      }
      const { user_id: _u, chapter_id: _c, region_id: _r, ...defaults } = req.body || {};
      const saved = await ensureMemberProfile({
        userId: req.userid,
        chapterId: req.chapter?._id,
        regionId: req.chapter?.region_id,
        defaults,
      });
      if (!saved) {
        return res.status(400).json({ error: 'Missing user, chapter, or region context' });
      }
      res.status(201).json(saved);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

router.get('/getallprofiles', async (req, res) => {
  try {
    const { region, chapter, vertical, sort, search, myChapterOnly } = req.query;

    const pipeline = [];

    pipeline.push(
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
          from: 'regions',
          localField: 'region_id',
          foreignField: '_id',
          as: 'region'
        }
      },
      { $unwind: { path: '$region', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'verticals',
          localField: 'vertical_ids',
          foreignField: '_id',
          as: 'verticals'
        }
      }
    );

    pipeline.push({
      $addFields: {
        chapter_name: '$chapter.chapter_name',
        region_name: '$region.region_name',
        vertical_names: {
          $map: { input: "$verticals", as: "v", in: "$$v.vertical_name" }
        },
        username: '$user.username'
      }
    });

    const matchStage = {};

    if (region && region !== "All Regions") {
      const cleanRegion = cleanSearchString(region, 64);
      if (cleanRegion) matchStage.region_name = { $regex: `^${escapeRegex(cleanRegion)}$`, $options: 'i' };
    }

    if (chapter && chapter !== "All Chapters") {
      const cleanChapter = cleanSearchString(chapter, 64);
      if (cleanChapter) matchStage.chapter_name = { $regex: `^${escapeRegex(cleanChapter)}$`, $options: 'i' };
    }

    if (vertical && vertical !== "All Verticals") {
      const cleanVertical = cleanSearchString(vertical, 64);
      if (cleanVertical) matchStage.vertical_names = { $regex: `^${escapeRegex(cleanVertical)}$`, $options: 'i' };
    }

    if (myChapterOnly === "true") {
      matchStage.chapter_id = new mongoose.Types.ObjectId(req.chapter._id);
    }

    const cleanSearch = cleanSearchString(search, 64);
    if (cleanSearch) {
      const searchRegex = { $regex: escapeRegex(cleanSearch), $options: 'i' };
      matchStage.$or = [
        { display_name: searchRegex },
        { username: searchRegex },
        { company_name: searchRegex },
        { company_email: searchRegex },
        { native_place: searchRegex },
        { chapter_name: searchRegex },
        { region_name: searchRegex },
        { vertical_names: searchRegex },
        { services: searchRegex }
      ];
    }

    if (Object.keys(matchStage).length > 0) {
      pipeline.push({ $match: matchStage });
    }

    let sortConfig = { createdAt: -1 };

    if (sort === "Name A-Z") {
      sortConfig = { username: 1 };
    } else if (sort === "Name Z-A") {
      sortConfig = { username: -1 };
    } else if (sort === "Chapter") {
      sortConfig = { chapter_name: 1, username: 1 };
    } else if (sort === "Region") {
      sortConfig = { region_name: 1, username: 1 };
    }

    pipeline.push({ $sort: sortConfig });

    pipeline.push({
      $project: {
        _id: 1,
        display_name: 1,
        profile_image_url: 1,
        company_phone: 1,
        company_email: 1,
        company_address: 1,
        blood_group: 1,
        vagai_category: 1,
        kulam_category: 1,
        native_place: 1,
        kuladeivam: 1,
        company_name: 1,
        user: {
          _id: "$user._id",
          username: "$username"
        },
        verticals: "$vertical_names",
        chapter: "$chapter_name",
        region: "$region_name",
        services: 1,
        createdAt: 1
      }
    });

    const docs = await MemberProfile.aggregate(pipeline);

    res.status(200).json(docs);
  } catch (err) {
    console.error('Error in /getallprofiles:', err);
    res.status(500).json({ error: err.message });
  }
});

router.get('/getallprofiles', async (req, res) => {
  try {
    const docs = await MemberProfile.aggregate([
      { $sort: { createdAt: -1 } },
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
        $lookup: {
          from: 'verticals',
          localField: 'vertical_ids',
          foreignField: '_id',
          as: 'verticals'
        }
      },
      {
        $lookup: {
          from: 'chapters',
          localField: 'chapter_id',
          foreignField: '_id',
          as: 'chapter'
        }
      },
      {
        $lookup: {
          from: 'regions',
          localField: 'region_id',
          foreignField: '_id',
          as: 'region'
        }
      },
      {
        $addFields: {
          chapter: { $ifNull: [{ $arrayElemAt: ["$chapter.chapter_name", 0] }, null] },
          region: { $ifNull: [{ $arrayElemAt: ["$region.region_name", 0] }, null] },
          verticals: { $ifNull: [{ $arrayElemAt: ["$verticals.vertical_name", 0] }, null] },
          user: {
            $cond: {
              if: { $isArray: ["$user"] },
              then: null,
              else: {
                _id: "$user._id",
                username: "$user.username"
              }
            }
          }
        }
      },
      {
        $project: {
          display_name: 1,
          profile_image_url: 1,
          company_phone: 1,
          company_email: 1,
          company_address: 1,
          blood_group: 1,
          vagai_category: 1,
          kulam_category: 1,
          native_place: 1,
          kuladeivam: 1,
          company_name: 1,
          user: 1,
          verticals: 1,
          services: 1,
          chapter: 1,
          region: 1
        }
      }
    ]);
    res.status(200).json(docs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/getprofile', async (req, res) => {
  try {
    let doc = await fetchPopulatedProfile(req.userid, req.chapter);

    if (!doc && req.userid && req.chapter?._id && req.chapter?.region_id) {
      await ensureMemberProfile({
        userId: req.userid,
        chapterId: req.chapter._id,
        regionId: req.chapter.region_id,
      });
      doc = await fetchPopulatedProfile(req.userid, req.chapter);
    }

    if (!doc) return res.status(404).json({ message: 'Profile not found' });

    res.status(200).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/getprofilebyid/:id', async (req, res) => {
  try {
    const profileId = req.params.id;

    if (!profileId) {
      return res.status(400).json({ error: 'Missing profile_id or user_id' });
    }

    if (!mongoose.Types.ObjectId.isValid(profileId)) {
      return res.status(400).json({ error: 'Invalid ID format' });
    }

    const chapter = await Chapter.findById(req.chapter._id);

    const [doc] = await MemberProfile.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(profileId) } },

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
        $lookup: {
          from: 'chapters',
          localField: 'chapter_id',
          foreignField: '_id',
          as: 'target_chapter'
        }
      },
      { $unwind: { path: '$target_chapter', preserveNullAndEmptyArrays: true } },
      {
        $lookup: {
          from: 'verticals',
          localField: 'vertical_ids',
          foreignField: '_id',
          as: 'verticals'
        }
      },

      {
        $project: {
          _id: 1,
          display_name: 1,
          profile_image_url: 1,
          company_phone: 1,
          company_email: 1,
          company_address: 1,
          personal_address: 1,
          dob: 1,
          wedding_date: 1,
          blood_group: 1,
          vagai_category: 1,
          kulam_category: 1,
          native_place: 1,
          kuladeivam: 1,
          company_name: 1,
          years_in_business: 1,
          annual_turnover: 1,
          website: 1,
          services: 1,
          ideal_referral: 1,
          bio: 1,
          elevator_pitch_30s: 1,
          why_sib: 1,
          createdAt: 1,
          updatedAt: 1,
          user: { _id: 1, name: 1, email: 1, username: 1 },
          verticals: { vertical_name: 1 },
          target_chapter: { chapter_name: 1, chapter_code: 1 }
        }
      }
    ]);

    if (!doc) {
      return res.status(404).json({ message: 'Profile not found' });
    }

    if (doc.verticals) {
      doc.vertical_names = doc.verticals.map(v => v.vertical_name)
    } else {
      doc.vertical_names = [];
    }

    doc.chaptername = doc.target_chapter ? doc.target_chapter.chapter_name : null;
    doc.chapter_code = doc.target_chapter ? doc.target_chapter.chapter_code : null;
    delete doc.target_chapter;

    res.status(200).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put(
  '/updateprofile',
  updateProfileValidation,
  handleValidationErrors,

  mapNamesToIds,
  mapverticalIds,
  async (req, res) => {
    try {
      
      const userProfile = await MemberProfile.findOne({ user_id: req.userid });

      if (!userProfile) {
        return res.status(404).json({ error: "User profile not found" });
      }

      if (req.body.vertical_ids && !Array.isArray(req.body.vertical_ids)) {
        req.body.vertical_ids = [req.body.vertical_ids];
      }
      const updated = await MemberProfile.findByIdAndUpdate(
        userProfile._id,
        req.body,
        { new: true, runValidators: true }
      );
      if (!updated)
        return res.status(404).json({ message: 'Profile not found' });
      res.status(200).json(updated);
    } catch (err) {
      console.log(err)
      res.status(500).json({ error: err.message });
    }
  }
);

router.delete(
  '/deleteprofilebyid/:id',

  idValidation,
  handleValidationErrors,
  async (req, res) => {
    try {
      const deleted = await MemberProfile.findByIdAndDelete(req.params.id);
      if (!deleted)
        return res.status(404).json({ message: 'Profile not found' });
      res.status(200).json({ message: 'Profile deleted successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

router.post(
  '/searchvertical',
  searchUserValidator,
  handleValidationErrors,
  async (req, res) => {
    try {
      const { substr } = req.body;

      if (!substr || substr.trim() === "") {
        return res.status(400).json({ error: "Search substring required." });
      }

      const matchedChapters = await Vertical.find({
        vertical_name: { $regex: escapeRegex(substr.trim().slice(0, 64)), $options: "i" }
      })
        .select("vertical_name")
        .limit(10);

      return res.status(200).json({
        results: matchedChapters.map(c => (c.vertical_name))
      });
    } catch (error) {
      return res.status(500).json({ error: "Internal Server Error." });
    }
  }
);

export default router;
