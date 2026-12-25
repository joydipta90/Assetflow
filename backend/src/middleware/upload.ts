import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

const IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);

const ATTACHMENT_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.txt', '.zip',
]);

const ATTACHMENT_MIME_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/webp', 'image/gif',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv', 'text/plain', 'application/zip', 'application/x-zip-compressed',
  'application/octet-stream',
]);

function makeStorage(subdir: string) {
  return multer.diskStorage({
    destination: path.join(env.uploadsDir, subdir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      const name = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}`;
      cb(null, name);
    },
  });
}

// Block SVG on uploads to prevent stored XSS
export const logoUpload = multer({
  storage: makeStorage('logos'),
  limits: { fileSize: env.maxLogoSizeBytes },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext) || (!IMAGE_MIME_TYPES.has(file.mimetype) || file.mimetype === 'image/svg+xml')) {
      return cb(AppError.badRequest('Only PNG, JPG, WebP, or GIF image files are allowed for logos.'));
    }
    cb(null, true);
  },
});

export const avatarUpload = multer({
  storage: makeStorage('avatars'),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext) || file.mimetype === 'image/svg+xml') {
      return cb(AppError.badRequest('Only PNG, JPG, WebP, or GIF images are allowed for avatars.'));
    }
    cb(null, true);
  },
});

export const assetFileUpload = multer({
  storage: makeStorage('assets'),
  limits: { fileSize: env.maxAttachmentSizeBytes },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ATTACHMENT_EXTENSIONS.has(ext) || !ATTACHMENT_MIME_TYPES.has(file.mimetype)) {
      return cb(AppError.badRequest('Unsupported file type for asset upload.'));
    }
    cb(null, true);
  },
});

export const messageFileUpload = multer({
  storage: makeStorage('messages'),
  limits: { fileSize: 25 * 1024 * 1024 }, // Dynamic policy check performed in route
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ATTACHMENT_EXTENSIONS.has(ext)) {
      return cb(AppError.badRequest('Unsupported attachment file type.'));
    }
    cb(null, true);
  },
});
