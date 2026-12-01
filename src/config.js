import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const MEDIA_DIR = path.join(ROOT, 'media');

const e = process.env;

export const config = {
  port: Number(e.PORT || 3000),
  model: 'claude-opus-5-5',
  anthropic: Boolean(e.ANTHROPIC_API_KEY),
  higgsfield: {
    enabled: Boolean(e.HF_API_KEY_ID && e.HF_API_KEY_SECRET),
    keyId: e.HF_API_KEY_ID,
    secret: e.HF_API_KEY_SECRET,
    endpoint: e.HF_VIDEO_ENDPOINT || 'kling-video/v3.0/pro/text-to-video',
  },
  youtube: {
    enabled: Boolean(e.YOUTUBE_CLIENT_ID && e.YOUTUBE_CLIENT_SECRET),
    clientId: e.YOUTUBE_CLIENT_ID,
    clientSecret: e.YOUTUBE_CLIENT_SECRET,
    privacy: e.YOUTUBE_PRIVACY || 'private',
  },
  tiktok: {
    enabled: Boolean(e.TIKTOK_CLIENT_KEY && e.TIKTOK_CLIENT_SECRET),
    clientKey: e.TIKTOK_CLIENT_KEY,
    clientSecret: e.TIKTOK_CLIENT_SECRET,
  },
  autoPublish: e.AUTO_PUBLISH === 'true',
  autoReply: e.AUTO_REPLY === 'true',
  commentsPollMinutes: Number(e.COMMENTS_POLL_MINUTES || 15),
};

export const baseUrl = () => `http://localhost:${config.port}`;
