const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');

// The installed multer-storage-cloudinary 2.x engine expects callback-style
// parameter getters and an old Cloudinary namespace. Keep the modern SDK
// directly in charge of property uploads and return Multer's expected shape.
function createPropertyCloudStorage(cloudinary, logger = console) {
  return {
    _handleFile(req, file, cb) {
      (async () => {
        let directory;
        try {
          directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'rentalhub-property-'));
          const extension = ({'image/jpeg':'.jpg','image/png':'.png','image/webp':'.webp','video/mp4':'.mp4','video/webm':'.webm','video/quicktime':'.mov'})[file.mimetype] || '.bin';
          const temporaryFile = path.join(directory, 'media' + extension);
          await pipeline(file.stream, fs.createWriteStream(temporaryFile, { mode: 0o600 }));
          if (file.stream.truncated || req.aborted) throw new Error('Property media upload was interrupted. Please retry.');
          const isVideo = file.mimetype.startsWith('video/');
          const result = await cloudinary.uploader.upload(temporaryFile, {
            folder: isVideo ? 'rental_platform/properties/videos' : 'rental_platform/properties/images',
            resource_type: isVideo ? 'video' : 'image',
            public_id: `${isVideo ? 'property_vid' : 'property_img'}_${Date.now()}_${crypto.randomUUID()}`,
            transformation: isVideo ? undefined : [{ width: 1200, height: 800, crop: 'limit' }],
            timeout: 30000,
          });
          if (!result?.secure_url || !result?.public_id) throw new Error('Media storage did not confirm the upload. Please retry.');
          return { path: result.secure_url, filename: result.public_id, size: result.bytes };
        } catch (error) {
          logger.error?.('Property media transfer failed', { code: error.code || error.http_code || 'MEDIA_UPLOAD_FAILED' });
          throw Object.assign(new Error('Property media could not be uploaded. Please retry.'), { status: 502, code: 'PROPERTY_MEDIA_UPLOAD_FAILED' });
        } finally {
          if (directory) await fs.promises.rm(directory, { recursive: true, force: true }).catch(() => {});
        }
      })().then(result => cb(null, result), cb);
    },
    _removeFile(req, file, cb) {
      if (!file.filename) return cb(null);
      cloudinary.uploader.destroy(file.filename, { resource_type: file.mimetype?.startsWith('video/') ? 'video' : 'image', timeout: 15000 })
        .then(() => cb(null), cb);
    },
  };
}

module.exports = { createPropertyCloudStorage };
