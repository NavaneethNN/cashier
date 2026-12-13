-- Staff choose their own PIN: a TL or associate has no PIN (password_hash null) until
-- they choose it at their first sign-in, or after the admin resets it. The admin must
-- always have a password. One ALTER TABLE, so both changes apply together (the migrator
-- runs statements without a transaction). No data changes.
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL, ADD CONSTRAINT "users_admin_password" CHECK ("users"."role" <> 'ADMIN' OR "users"."password_hash" IS NOT NULL);
