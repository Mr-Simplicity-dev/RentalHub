const fs = require('fs');
const path = require('path');
const axios = require('axios');
const cloudinary = require('cloudinary').v2;
const db = require('../middleware/database');
const logger = require('./logger');
const {
  createTourVideo,
  isFfmpegAvailable,
  makeScratchDir,
  cleanupScratchDir,
  buildNarrationTrack,
  resolveFfmpegPath,
  probeMediaDimensions,
  GUIDED_SHOTS,
  BRAND_PHONE,
  buildFactsLine,
} = require('./propertyTourVideo');
const { selectTrackForProperty, getMusicSettings } = require('../../controllers/propertyTourMusicController');
const { generateNarrationScript } = require('./propertyTourNarration');
const { synthesizeSpeech, isVoiceConfigured } = require('./propertyTourVoiceService');
const { buildFeatureHighlights } = require('./propertyFeatureSchema');

/**
 * Builds the automatic tour video for a property.
 *
 * Photos live on Cloudinary, so this downloads them, encodes a Ken Burns tour
 * and uploads the result back to Cloudinary as a property video - the same
 * place a manually uploaded video would go. Nothing is stored locally beyond a
 * temporary scratch directory that is always removed.
 *
 * Every failure path returns quietly. A listing must never be held back or
 * broken because its video could not be made.
 */

const MIN_PHOTOS = 2;
const DOWNLOAD_TIMEOUT_MS = 20000;
const SHOT_LABEL_BY_KEY = new Map(GUIDED_SHOTS.map((shot) => [shot.key, shot.label]));

const labelForShotKey = (key) =>
  SHOT_LABEL_BY_KEY.get(String(key || '').trim().toLowerCase()) || '';

/**
 * The number shown on the video. Each state can have its own line, so this
 * prefers a per-state entry and falls back to the platform-wide number.
 * Configure with PROPERTY_TOUR_PHONE_STATES as JSON, e.g.
 *   {"Lagos":"0803...","Federal Capital Territory":"0906..."}
 */
const resolvePhoneForState = (stateName) => {
  if (!stateName) return BRAND_PHONE;

  try {
    const map = JSON.parse(process.env.PROPERTY_TOUR_PHONE_STATES || '{}');
    const key = String(stateName).trim();
    if (map && typeof map === 'object' && map[key]) return String(map[key]);
  } catch (error) {
    logger.warn(`PROPERTY_TOUR_PHONE_STATES is not valid JSON: ${error.message}`);
  }

  return BRAND_PHONE;
};

let cloudinaryConfigured = false;

const ensureCloudinary = () => {
  if (cloudinaryConfigured) return true;

  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;

  if (!cloud_name || !api_key || !api_secret) return false;

  cloudinary.config({ cloud_name, api_key, api_secret });
  cloudinaryConfigured = true;
  return true;
};

const extensionFor = (url, fallback = '.jpg') => {
  const match = String(url || '').split('?')[0].match(/\.(jpe?g|png|webp|gif)$/i);
  return match ? `.${match[1].toLowerCase()}` : fallback;
};

const videoExtensionFor = (url) => {
  const match = String(url || '').split('?')[0].match(/\.(mp4|mov|m4v|webm|avi|mkv)$/i);
  return match ? `.${match[1].toLowerCase()}` : '.mp4';
};

const downloadMedia = async (url, destinationPath, index) => {
  const response = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: DOWNLOAD_TIMEOUT_MS,
    maxContentLength: 120 * 1024 * 1024,
  });

  fs.writeFileSync(destinationPath, Buffer.from(response.data));
  return destinationPath;
};

const downloadPhoto = async (url, destinationBase, index) => {
  const response = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: DOWNLOAD_TIMEOUT_MS,
    maxContentLength: 25 * 1024 * 1024,
  });

  const filePath = `${destinationBase}_${index}${extensionFor(url)}`;
  fs.writeFileSync(filePath, Buffer.from(response.data));
  return filePath;
};

const fetchPropertyPhotos = async (propertyId) => {
  const result = await db.query(
    `SELECT photo_url
     FROM property_photos
     WHERE property_id = $1
     ORDER BY is_primary DESC, upload_order ASC, id ASC
     LIMIT 12`,
    [propertyId]
  );

  return result.rows.map((row) => row.photo_url).filter(Boolean);
};

const fetchPropertyClips = async (propertyId) => {
  try {
    const result = await db.query(
      `SELECT clip_url, shot_key
       FROM property_clips
       WHERE property_id = $1
       ORDER BY clip_order ASC, id ASC
       LIMIT 4`,
      [propertyId]
    );

    return result.rows
      .map((row) => ({
        url: row.clip_url,
        shotKey: row.shot_key || null,
      }))
      .filter((clip) => Boolean(clip.url));
  } catch (error) {
    // The table may not exist yet on a server that has not migrated. A tour
    // without clips is still a good tour, so this never fails the job.
    logger.warn(`Property clips unavailable for #${propertyId}: ${error.message}`);
    return [];
  }
};

const uploadTourToCloudinary = async (filePath) =>
  new Promise((resolve, reject) => {
    cloudinary.uploader.upload(
      filePath,
      {
        resource_type: 'video',
        folder: 'rental_platform/properties/videos',
        public_id: `property_tour_${Date.now()}`,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
  });

/**
 * Generate and attach a tour video for one property.
 * Returns true only when a video was produced and saved.
 */
const generatePropertyTour = async ({ propertyId, force = false, logger: reqLogger = logger } = {}) => {
  const id = Number(propertyId);
  if (!Number.isInteger(id) || id <= 0) return false;

  try {
    if (!isFfmpegAvailable()) {
      reqLogger.warn?.('Property tour skipped: ffmpeg is not available on this server');
      return false;
    }

    if (!ensureCloudinary()) {
      reqLogger.warn?.('Property tour skipped: Cloudinary is not configured');
      return false;
    }

    const existing = await db.query(
      `SELECT id, title, video_url, city, area, state,
              property_type, bedrooms, bathrooms, rent_amount, payment_frequency,
              structured_features
       FROM properties WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (!existing.rows.length) return false;

    // Never overwrite a real video the landlord shot and uploaded himself.
    if (!force && existing.rows[0].video_url) return false;

    const photoUrls = await fetchPropertyPhotos(id);
    const clips = await fetchPropertyClips(id);

    if (photoUrls.length < MIN_PHOTOS && !clips.length) {
      reqLogger.warn?.(`Property tour skipped for #${id}: needs at least ${MIN_PHOTOS} photos`);
      return false;
    }

    const scratch = makeScratchDir();
    try {
      const downloaded = [];
      const minWidth = Number(process.env.PROPERTY_TOUR_MIN_PHOTO_WIDTH) || 640;
      const minHeight = Number(process.env.PROPERTY_TOUR_MIN_PHOTO_HEIGHT) || 480;
      for (let index = 0; index < photoUrls.length; index += 1) {
        try {
          const photoPath = await downloadPhoto(
            photoUrls[index],
            path.join(scratch, 'shot'),
            index
          );
          // A thumbnail cannot fill a 4K frame without falling apart, so it is
          // dropped rather than smeared across the whole video.
          const dimensions = await probeMediaDimensions(resolveFfmpegPath(), photoPath);
          if (dimensions && (dimensions.width < minWidth || dimensions.height < minHeight)) {
            reqLogger.warn?.(
              `Property tour: skipping photo ${index + 1} (${dimensions.width}x${dimensions.height} is below ${minWidth}x${minHeight})`
            );
            try {
              fs.unlinkSync(photoPath);
            } catch {}
            continue;
          }
          downloaded.push(photoPath);
        } catch (downloadError) {
          reqLogger.warn?.(`Property tour: skipping unreadable photo ${index + 1}: ${downloadError.message}`);
        }
      }

      const downloadedClips = [];
      const clipLabels = [];
      for (let index = 0; index < clips.length; index += 1) {
        const clip = clips[index];
        try {
          const downloadedClip = await downloadMedia(
            clip.url,
            path.join(scratch, `clip_${index}${videoExtensionFor(clip.url)}`),
            index
          );
          downloadedClips.push(downloadedClip);
          clipLabels.push(labelForShotKey(clip.shotKey));
        } catch (clipError) {
          reqLogger.warn?.(`Property tour: skipping unreadable clip ${index + 1}: ${clipError.message}`);
        }
      }

      // A single still is not a tour, but a clip is motion: a property with one
      // photo and one clip still has a story worth telling.
      if (downloaded.length < MIN_PHOTOS && !downloadedClips.length) {
        reqLogger.warn?.(`Property tour skipped for #${id}: too few photos downloaded`);
        return false;
      }

      const guidedShots = GUIDED_SHOTS.slice(0, downloaded.length);
      const labels = guidedShots.map((shot) => shot.label);
      const shotKeys = guidedShots.map((shot) => shot.key);
      const outputPath = path.join(scratch, `tour_${id}.mp4`);

      const property = existing.rows[0];
      const location = [property.area, property.city, property.state].filter(Boolean).join(', ');
      const facts = buildFactsLine({
        rentAmount: property.rent_amount,
        paymentFrequency: property.payment_frequency,
        bedrooms: property.bedrooms,
        bathrooms: property.bathrooms,
        propertyType: property.property_type,
      });

      // Music library selection (optional, never blocks)
      let musicTrack = null;
      let musicPath = null;
      let musicSettings = {};
      try {
        musicSettings = await getMusicSettings();
        musicTrack = await selectTrackForProperty(property.property_type);
        if (musicTrack?.file_url) {
          if (/^https?:\/\//i.test(musicTrack.file_url)) {
            musicPath = path.join(scratch, `music${extensionFor(musicTrack.file_url, '.mp3')}`);
            await downloadMedia(musicTrack.file_url, musicPath, 0);
          } else {
            const candidate = path.isAbsolute(musicTrack.file_url)
              ? musicTrack.file_url
              : path.join(process.cwd(), musicTrack.file_url.replace(/^\/+/, ''));
            if (fs.existsSync(candidate)) musicPath = candidate;
          }
        }
      } catch (musicError) {
        reqLogger.warn?.(`Property tour: music skipped: ${musicError.message}`);
        musicTrack = null;
        musicPath = null;
      }

      // Narration is generated from verified property data only. Voice is
      // optional; when no provider is configured the script is still computed
      // (so overlays/timings stay deterministic) but nothing is spoken.
      let narrationPath = null;
      let narrationSegments = [];
      const parsedStructuredFeatures =
        property.structured_features && typeof property.structured_features === 'object'
          ? property.structured_features
          : {};
      const featureHighlights = buildFeatureHighlights(parsedStructuredFeatures, 4);

      try {
        narrationSegments = generateNarrationScript(
          {
            ...property,
            area: property.area,
            city: property.city,
            state: property.state,
          },
          guidedShots.map((shot) => shot.key),
          parsedStructuredFeatures
        );
      } catch (narrationError) {
        reqLogger.warn?.(`Property tour: narration script skipped: ${narrationError.message}`);
        narrationSegments = [];
      }

      if (isVoiceConfigured() && narrationSegments.length) {
        try {
          const voicePaths = [];
          for (const segment of narrationSegments) {
            const voicePath = await synthesizeSpeech({
              text: segment.text,
              outputPath: path.join(scratch, `voice_${segment.scene}.mp3`),
              logger: reqLogger,
            });
            if (voicePath) voicePaths.push(voicePath);
          }
          if (voicePaths.length) {
            narrationPath = await buildNarrationTrack({
              binary: resolveFfmpegPath(),
              segmentPaths: voicePaths,
              outputPath: path.join(scratch, 'narration.mp3'),
              logger: reqLogger,
            });
          }
        } catch (voiceError) {
          reqLogger.warn?.(`Property tour: voice skipped: ${voiceError.message}`);
          narrationPath = null;
        }
      }

      const uploadedVariants = [];

      const produced = await createTourVideo({
        photoPaths: downloaded,
        outputPath,
        labels,
        shotKeys,
        title: property.title || '',
        location,
        phone: resolvePhoneForState(property.state),
        facts,
        featureHighlights,
        propertyType: property.property_type || '',
        clipPaths: downloadedClips,
        clipLabels,
        musicTrack,
        musicPath,
        musicSettings,
        narrationPath,
        narrationSegments,
        voiceEnabled: Boolean(narrationPath),
        onVariant: async (variant) => {
          const uploadedVariant = await uploadTourToCloudinary(variant.path);
          const url = uploadedVariant?.secure_url || uploadedVariant?.url;
          if (url) {
            uploadedVariants.push({
              format: variant.format,
              label: variant.label,
              url,
            });
          }
        },
        logger: reqLogger,
      });

      if (!produced) return false;

      const uploaded = await uploadTourToCloudinary(produced);
      const videoUrl = uploaded?.secure_url || uploaded?.url;
      if (!videoUrl) return false;

      await db
        .query(`ALTER TABLE properties ADD COLUMN IF NOT EXISTS video_variants JSONB NOT NULL DEFAULT '[]'::jsonb`)
        .catch(() => {});

      try {
        await db.query(
          `UPDATE properties
           SET video_url = $1,
               video_variants = $2::jsonb,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3`,
          [videoUrl, JSON.stringify(uploadedVariants), id]
        );
      } catch (variantColumnError) {
        reqLogger.warn?.(`Property tour variants not stored: ${variantColumnError.message}`);
        await db.query(
          `UPDATE properties
           SET video_url = $1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $2`,
          [videoUrl, id]
        );
      }

      reqLogger.info?.(`Property tour video generated for #${id}`);
      return true;
    } finally {
      cleanupScratchDir(scratch);
    }
  } catch (error) {
    reqLogger.error?.('Property tour generation error:', error);
    return false;
  }
};

module.exports = {
  generatePropertyTour,
  fetchPropertyPhotos,
  fetchPropertyClips,
  ensureCloudinary,
  resolvePhoneForState,
  MIN_PHOTOS,
};
