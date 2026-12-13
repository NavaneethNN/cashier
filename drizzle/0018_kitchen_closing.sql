-- The Kitchen gets its own Stock Closing sheet and (optional) Vista upload: allow
-- sheet = 'kitchen'. Each table's check is replaced in one ALTER TABLE, so it is never
-- left without one (the migrator runs statements without a transaction). No data changes.
ALTER TABLE "closing_sheets" DROP CONSTRAINT "closing_sheets_sheet_check", ADD CONSTRAINT "closing_sheets_sheet_check" CHECK ("closing_sheets"."sheet" IN ('gold', 'lobby-lounge', 'kitchen'));--> statement-breakpoint
ALTER TABLE "test"."closing_sheets" DROP CONSTRAINT "closing_sheets_sheet_check", ADD CONSTRAINT "closing_sheets_sheet_check" CHECK ("test"."closing_sheets"."sheet" IN ('gold', 'lobby-lounge', 'kitchen'));--> statement-breakpoint
ALTER TABLE "vista_uploads" DROP CONSTRAINT "vista_uploads_sheet_check", ADD CONSTRAINT "vista_uploads_sheet_check" CHECK ("vista_uploads"."sheet" IN ('gold', 'lobby-lounge', 'kitchen'));--> statement-breakpoint
ALTER TABLE "test"."vista_uploads" DROP CONSTRAINT "vista_uploads_sheet_check", ADD CONSTRAINT "vista_uploads_sheet_check" CHECK ("test"."vista_uploads"."sheet" IN ('gold', 'lobby-lounge', 'kitchen'));
