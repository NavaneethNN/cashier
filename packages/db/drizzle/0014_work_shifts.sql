CREATE TABLE "cash_reopenings" (
	"user_id" uuid NOT NULL,
	"business_date" date NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"granted_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_reopenings_user_id_business_date_pk" PRIMARY KEY("user_id","business_date")
);
--> statement-breakpoint
CREATE TABLE "work_shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"name" varchar(40) NOT NULL,
	"short_name" varchar(6) NOT NULL,
	"start_minute" integer NOT NULL,
	"end_minute" integer NOT NULL,
	"works_as" text NOT NULL,
	"color" text DEFAULT 'sky' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"cash_close_minutes" integer,
	"stock_close_minutes" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_shifts_minutes_check" CHECK ("work_shifts"."start_minute" BETWEEN 0 AND 1439 AND "work_shifts"."end_minute" BETWEEN 0 AND 1439 AND "work_shifts"."start_minute" <> "work_shifts"."end_minute"),
	CONSTRAINT "work_shifts_works_as_check" CHECK ("work_shifts"."works_as" IN ('MORNING', 'MID', 'EVENING')),
	CONSTRAINT "work_shifts_close_check" CHECK (("work_shifts"."cash_close_minutes" IS NULL OR "work_shifts"."cash_close_minutes" BETWEEN 0 AND 1440) AND ("work_shifts"."stock_close_minutes" IS NULL OR "work_shifts"."stock_close_minutes" BETWEEN 0 AND 1440))
);
--> statement-breakpoint
ALTER TABLE "staff_shifts" ALTER COLUMN "shift" SET DATA TYPE text USING "shift"::text;--> statement-breakpoint
ALTER TABLE "cash_reopenings" ADD CONSTRAINT "cash_reopenings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_reopenings" ADD CONSTRAINT "cash_reopenings_granted_by_users_id_fk" FOREIGN KEY ("granted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_shifts_name_unique" ON "work_shifts" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "staff_shifts_shift_idx" ON "staff_shifts" USING btree ("shift");--> statement-breakpoint
-- The shifts used until now, with their hours. Cash closes 2 hours after the shift ends.
INSERT INTO "work_shifts" ("id", "name", "short_name", "start_minute", "end_minute", "works_as", "color", "cash_close_minutes") VALUES
	('MORNING', 'Morning', 'M', 540, 1080, 'MORNING', 'amber', 120),
	('MID', 'Mid', 'Mid', 720, 1260, 'MID', 'emerald', 120),
	('EVENING', 'Evening', 'E', 1020, 180, 'EVENING', 'violet', 120);
--> statement-breakpoint
-- A roster entry names a configured shift, or WEEK_OFF.
CREATE FUNCTION staff_shifts_shift_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.shift <> 'WEEK_OFF' AND NOT EXISTS (SELECT 1 FROM work_shifts WHERE id = NEW.shift) THEN
		RAISE EXCEPTION 'Unknown shift %', NEW.shift USING ERRCODE = '23503';
	END IF;
	RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER staff_shifts_shift_guard BEFORE INSERT OR UPDATE OF shift ON staff_shifts
	FOR EACH ROW EXECUTE FUNCTION staff_shifts_shift_guard();
--> statement-breakpoint
-- A shift on any roster day stays (archive it instead); its id never changes.
CREATE FUNCTION work_shifts_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF TG_OP = 'UPDATE' THEN
		IF NEW.id <> OLD.id THEN
			RAISE EXCEPTION 'A shift id cannot change' USING ERRCODE = '23503';
		END IF;
		RETURN NEW;
	END IF;
	IF EXISTS (SELECT 1 FROM staff_shifts WHERE shift = OLD.id) THEN
		RAISE EXCEPTION 'Shift % is on the roster', OLD.id USING ERRCODE = '23503';
	END IF;
	RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER work_shifts_guard BEFORE UPDATE OF id OR DELETE ON work_shifts
	FOR EACH ROW EXECUTE FUNCTION work_shifts_guard();
