const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cloudinary = require('cloudinary').v2;
const logger = require('../utils/logger');

const MAGIC_BYTE_CHECKS = {
  jpeg: { offset: 0, bytes: [0xFF, 0xD8, 0xFF] },
  png: { offset: 0, bytes: [0x89, 0x50, 0x4E, 0x47] },
  gif: { offset: 0, bytes: [0x47, 0x49, 0x46, 0x38] },
  webp: { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
  mp4: { offset: 4, bytes: [0x66, 0x74, 0x79, 0x70] },
  webm: { offset: 0, bytes: [0x1A, 0x45, 0xDF, 0xA3] },
  pdf: { offset: 0, bytes: [0x25, 0x50, 0x44, 0x46] },
};

const validateFileMagicBytes = (filePath) => {
  if (!filePath) return false;
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, header, 0, 16, 0);
    if (bytesRead < 4) return false;
    for (const [, spec] of Object.entries(MAGIC_BYTE_CHECKS)) {
      if (bytesRead < spec.offset + spec.bytes.length) continue;
      if (spec.bytes.every((b, i) => header[spec.offset + i] === b)) return true;
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
};

// Handle both old and new versions of multer-storage-cloudinary
const cloudinaryModule = require('multer-storage-cloudinary');
const CloudinaryStorage =
  cloudinaryModule.CloudinaryStorage || cloudinaryModule;

/**
 * Lazy-init: configure Cloudinary on first upload request
 * instead of at module load time.
 */
let cloudinaryConfigured = false;
const ensureCloudinaryConfig = () => {
  if (cloudinaryConfigured) return;
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;

  if (!cloud_name || !api_key || !api_secret) {
    throw new Error(
      'Cloudinary configuration is missing. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
    );
  }

  cloudinary.config({ cloud_name, api_key, api_secret });
  cloudinaryConfigured = true;
};

// Wrap multer middleware to ensure Cloudinary config before processing
const withCloudinaryConfig = (uploadMiddleware) => {
  return (req, res, next) => {
    try {
      ensureCloudinaryConfig();
      uploadMiddleware(req, res, async (uploadError) => {
        if (!uploadError) return next();

        const uploadedFiles = [
          ...(req.file ? [req.file] : []),
          ...(Array.isArray(req.files) ? req.files : Object.values(req.files || {}).flat()),
        ];
        for (const file of uploadedFiles) {
          const publicId = file.filename || file.public_id;
          if (!publicId) {
            logger.error('Partial Cloudinary upload could not be cleaned up because its public ID is missing.', {
              fieldname: file.fieldname,
            });
            continue;
          }
          try {
            await cloudinary.uploader.destroy(publicId, {
              resource_type: String(file.mimetype || '').startsWith('video/') ? 'video' : 'image',
            });
          } catch (cleanupError) {
            logger.error('Partial Cloudinary upload cleanup failed.', {
              publicId,
              error: cleanupError.message,
            });
          }
        }
        return next(uploadError);
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: err.message,
      });
    }
  };
};

// ---------------- PASSPORT STORAGE ----------------

const passportStorage = new CloudinaryStorage({
  cloudinary,
  params: {
    folder: 'rental_platform/passports',
    format: async () => 'png',
    public_id: () => `passport_${Date.now()}`,
    transformation: [{ width: 500, height: 500, crop: 'limit' }],
  },
});

// ---------------- PROPERTY MEDIA STORAGE ----------------
// Handles BOTH images and video dynamically

const propertyMediaStorage = new CloudinaryStorage({
  cloudinary,
  params: async (req, file) => {
    const isVideo = file.mimetype.startsWith('video/');

    return {
      folder: isVideo
        ? 'rental_platform/properties/videos'
        : 'rental_platform/properties/images',
      resource_type: isVideo ? 'video' : 'image',
      public_id: `${isVideo ? 'property_vid' : 'property_img'}_${Date.now()}_${crypto.randomUUID()}`,
      transformation: isVideo
        ? undefined
        : [{ width: 1200, height: 800, crop: 'limit' }],
    };
  },
});

// ---------------- FILTER ----------------

const mediaFilter = (req, file, cb) => {
  if (
    (file.mimetype && file.mimetype.startsWith('image/')) ||
    (file.mimetype && file.mimetype.startsWith('video/'))
  ) {
    cb(null, true);
  } else {
    cb(new Error('Only image or video files are allowed!'), false);
  }
};

// ---------------- UPLOADERS ----------------

const uploadPassport = multer({
  storage: passportStorage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  },
  limits: { fileSize: 5 * 1024 * 1024 },
}).single('passport');

const uploadPassportWithValidation = (req, res, next) => {
  uploadPassport(req, res, (err) => {
    if (err) return next(err);
    if (req.file && !validateFileMagicBytes(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      return res.status(400).json({
        success: false,
        message: 'File content does not match allowed file types. The file may be corrupted or renamed.',
      });
    }
    next();
  });
};

// Handles: images[] (up to 20) + video (1)
const uploadPropertyMedia = multer({
  storage: propertyMediaStorage,
  fileFilter: mediaFilter,
  limits: { fileSize: 50 * 1024 * 1024 },
}).fields([
  { name: 'images', maxCount: 20 },
  { name: 'video', maxCount: 1 },
]);

const uploadPropertyPhotos = multer({
  storage: propertyMediaStorage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed!'), false);
    }
  },
  limits: { fileSize: 20 * 1024 * 1024 },
}).array('photos', 20);

const uploadStagedPropertyPhoto = multer({
  storage: propertyMediaStorage,
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype);
    cb(allowed ? null : new Error('Only JPEG, PNG or WebP images are allowed'), allowed);
  },
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
}).array('photos', 1);

// Property clips: short live-camera video clips blended into the tour video.
// Capped at 25 MB each because a clip is a few seconds, not a full film, and
// landlords are often on mobile data.
const MAX_PROPERTY_CLIPS = 4;

const uploadPropertyClips = multer({
  storage: propertyMediaStorage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith('video/')) {
      cb(null, true);
    } else {
      cb(new Error('Only video files are allowed!'), false);
    }
  },
  limits: { fileSize: 25 * 1024 * 1024 },
}).array('clips', MAX_PROPERTY_CLIPS);

// ---------------- LOCAL PASSPORT STORAGE (primary) ----------------

const passportUploadDir = path.join(__dirname, '..', '..', 'uploads', 'passports');
if (!fs.existsSync(passportUploadDir)) {
  fs.mkdirSync(passportUploadDir, { recursive: true });
}

const ALLOWED_PASSPORT_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const passportDiskStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, passportUploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_PASSPORT_EXTENSIONS.has(ext)) {
      return cb(new Error(`Invalid file extension "${ext}". Allowed: ${Array.from(ALLOWED_PASSPORT_EXTENSIONS).join(', ')}`));
    }
    cb(null, `passport_${req.assistedPassportSubject?.id || (req.user ? req.user.id : 'anon')}_${Date.now()}_${require('crypto').randomBytes(6).toString('hex')}${ext}`);
  }
});

const uploadPassportLocal = multer({
  storage: passportDiskStorage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith('image/')) {
      return cb(new Error('Only image files are allowed'));
    }
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_PASSPORT_EXTENSIONS.has(ext)) {
      return cb(new Error('Invalid image file type'));
    }
    cb(null, true);
  }
}).single('passport');

const validateFileMagicBytesMiddleware = (req, res, next) => {
  if (!req.file) return next();
  if (!validateFileMagicBytes(req.file.path)) {
    try { fs.unlinkSync(req.file.path); } catch (_) {}
    return res.status(400).json({
      success: false,
      message: 'File content does not match allowed file types. The file may be corrupted or renamed.',
    });
  }
  next();
};

// Re-encode an uploaded image with sharp: strips EXIF/embedded metadata and
// normalises the image (auto-orient, resize, JPEG) so no hidden data survives.
const reprocessPassportImage = async (req, res, next) => {
  if (!req.file || !req.file.path) return next();

  try {
    const sharp = require('sharp');
    const jpgPath = req.file.path.replace(/\.[^.]+$/, '') + '.processed.jpg';

    await sharp(req.file.path, { failOn: 'error' })
      .rotate()
      .resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toFile(jpgPath);

    if (jpgPath !== req.file.path) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
    }
    req.file.path = jpgPath;
    req.file.filename = path.basename(jpgPath);
    next();
  } catch (error) {
    try { fs.unlinkSync(req.file.path); } catch (_) {}
    return res.status(400).json({
      success: false,
      message: 'Could not process the image. Please upload a valid image file.',
    });
  }
};

// ClamAV malware scan (best-effort). Deletes + rejects infected uploads.
const scanUploadForMalware = async (req, res, next) => {
  if (!req.file || !req.file.path) return next();

  try {
    const { scanFileForMalware } = require('../utils/clamav');
    const result = await scanFileForMalware(req.file.path);
    if (result.infected) {
      try { fs.unlinkSync(req.file.path); } catch (_) {}
      return res.status(400).json({
        success: false,
        message: 'Upload rejected: the file appears to be infected.',
      });
    }
  } catch (error) {
    // fail open — never block uploads on scanner failure
  }
  next();
};

module.exports = {
  uploadPassport: withCloudinaryConfig(uploadPassportWithValidation),
  uploadPassportLocal,
  uploadPropertyMedia: withCloudinaryConfig(uploadPropertyMedia),
  uploadPropertyPhotos: withCloudinaryConfig(uploadPropertyPhotos),
  uploadStagedPropertyPhoto: withCloudinaryConfig(uploadStagedPropertyPhoto),
  uploadPropertyClips: withCloudinaryConfig(uploadPropertyClips),
  MAX_PROPERTY_CLIPS,
  validateFileMagicBytes,
  validateFileMagicBytesMiddleware,
  reprocessPassportImage,
  scanUploadForMalware,
  cloudinary,
  ensureCloudinaryConfig,
};

