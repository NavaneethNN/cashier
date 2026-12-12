CREATE TABLE "closing_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"period" varchar(10) NOT NULL,
	"sheet" varchar(20) NOT NULL,
	"adjustments" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" uuid,
	"snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "closing_sheets_sheet_check" CHECK ("closing_sheets"."sheet" IN ('gold', 'lobby-lounge')),
	CONSTRAINT "closing_sheets_period_check" CHECK ("closing_sheets"."period" IN ('morning', 'evening', 'day')),
	CONSTRAINT "closing_sheets_locked_snapshot" CHECK ("closing_sheets"."locked_at" IS NULL OR "closing_sheets"."snapshot" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "test"."closing_sheets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_date" date NOT NULL,
	"period" varchar(10) NOT NULL,
	"sheet" varchar(20) NOT NULL,
	"adjustments" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" uuid,
	"snapshot" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "closing_sheets_sheet_check" CHECK ("test"."closing_sheets"."sheet" IN ('gold', 'lobby-lounge')),
	CONSTRAINT "closing_sheets_period_check" CHECK ("test"."closing_sheets"."period" IN ('morning', 'evening', 'day')),
	CONSTRAINT "closing_sheets_locked_snapshot" CHECK ("test"."closing_sheets"."locked_at" IS NULL OR "test"."closing_sheets"."snapshot" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "closing_sheets" ADD CONSTRAINT "closing_sheets_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."closing_sheets" ADD CONSTRAINT "closing_sheets_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "closing_sheets_date_period_sheet_unique" ON "closing_sheets" USING btree ("business_date","period","sheet");--> statement-breakpoint
CREATE UNIQUE INDEX "closing_sheets_date_period_sheet_unique" ON "test"."closing_sheets" USING btree ("business_date","period","sheet");