CREATE TABLE "qr_batch_prints" (
	"run_id" uuid NOT NULL,
	"window_no" integer NOT NULL,
	"printed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"printed_by" uuid,
	CONSTRAINT "qr_batch_prints_run_id_window_no_pk" PRIMARY KEY("run_id","window_no"),
	CONSTRAINT "qr_batch_prints_window_range" CHECK ("qr_batch_prints"."window_no" >= 0)
);
--> statement-breakpoint
CREATE TABLE "qr_batch_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"mode" varchar(10) NOT NULL,
	"minutes" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"stopped_at" timestamp with time zone,
	"started_by" uuid,
	"stopped_by" uuid,
	CONSTRAINT "qr_batch_runs_mode_valid" CHECK ("qr_batch_runs"."mode" IN ('interval', 'timer')),
	CONSTRAINT "qr_batch_runs_minutes_range" CHECK ("qr_batch_runs"."minutes" >= 1 AND "qr_batch_runs"."minutes" <= 60),
	CONSTRAINT "qr_batch_runs_ends_after_start" CHECK ("qr_batch_runs"."ends_at" > "qr_batch_runs"."started_at")
);
--> statement-breakpoint
CREATE TABLE "test"."qr_batch_prints" (
	"run_id" uuid NOT NULL,
	"window_no" integer NOT NULL,
	"printed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"printed_by" uuid,
	CONSTRAINT "qr_batch_prints_run_id_window_no_pk" PRIMARY KEY("run_id","window_no"),
	CONSTRAINT "qr_batch_prints_window_range" CHECK ("test"."qr_batch_prints"."window_no" >= 0)
);
--> statement-breakpoint
CREATE TABLE "test"."qr_batch_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"mode" varchar(10) NOT NULL,
	"minutes" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"stopped_at" timestamp with time zone,
	"started_by" uuid,
	"stopped_by" uuid,
	CONSTRAINT "qr_batch_runs_mode_valid" CHECK ("test"."qr_batch_runs"."mode" IN ('interval', 'timer')),
	CONSTRAINT "qr_batch_runs_minutes_range" CHECK ("test"."qr_batch_runs"."minutes" >= 1 AND "test"."qr_batch_runs"."minutes" <= 60),
	CONSTRAINT "qr_batch_runs_ends_after_start" CHECK ("test"."qr_batch_runs"."ends_at" > "test"."qr_batch_runs"."started_at")
);
--> statement-breakpoint
ALTER TABLE "qr_batch_prints" ADD CONSTRAINT "qr_batch_prints_run_id_qr_batch_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."qr_batch_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_batch_prints" ADD CONSTRAINT "qr_batch_prints_printed_by_users_id_fk" FOREIGN KEY ("printed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_batch_runs" ADD CONSTRAINT "qr_batch_runs_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_batch_runs" ADD CONSTRAINT "qr_batch_runs_started_by_users_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qr_batch_runs" ADD CONSTRAINT "qr_batch_runs_stopped_by_users_id_fk" FOREIGN KEY ("stopped_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_batch_prints" ADD CONSTRAINT "qr_batch_prints_run_id_qr_batch_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "test"."qr_batch_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_batch_prints" ADD CONSTRAINT "qr_batch_prints_printed_by_users_id_fk" FOREIGN KEY ("printed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_batch_runs" ADD CONSTRAINT "qr_batch_runs_section_id_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_batch_runs" ADD CONSTRAINT "qr_batch_runs_started_by_users_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "test"."qr_batch_runs" ADD CONSTRAINT "qr_batch_runs_stopped_by_users_id_fk" FOREIGN KEY ("stopped_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "qr_batch_runs_section_idx" ON "qr_batch_runs" USING btree ("section_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_batch_runs_one_open" ON "qr_batch_runs" USING btree ("section_id") WHERE "qr_batch_runs"."stopped_at" IS NULL;--> statement-breakpoint
CREATE INDEX "qr_batch_runs_section_idx" ON "test"."qr_batch_runs" USING btree ("section_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "qr_batch_runs_one_open" ON "test"."qr_batch_runs" USING btree ("section_id") WHERE "test"."qr_batch_runs"."stopped_at" IS NULL;