-- Phase 5: FCM device tokens for push notifications
ALTER TABLE users ADD COLUMN IF NOT EXISTS device_token TEXT;
