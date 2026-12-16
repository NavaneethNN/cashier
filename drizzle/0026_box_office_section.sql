-- Box Office: a roster section where staff declare cash only (no stock counting).
-- Data only, safe to re-run.
INSERT INTO "sections" ("name", "slug") VALUES ('Box Office', 'box-office') ON CONFLICT DO NOTHING;
