-- Vista's Cashier Shift Summary per business date (who is in the report and their figures).
-- Once a date has one, only the staff in it with cash or card must declare.
-- Each table is created whole in one statement, and every statement can run again safely
-- (the migrator runs them one by one, outside a transaction).
CREATE TABLE IF NOT EXISTS "cash_vista_reports" (
	"business_date" date PRIMARY KEY NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"period" varchar(120) NOT NULL,
	"lines" jsonb NOT NULL,
	"uploaded_by" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_vista_reports_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "test"."cash_vista_reports" (
	"business_date" date PRIMARY KEY NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"period" varchar(120) NOT NULL,
	"lines" jsonb NOT NULL,
	"uploaded_by" uuid,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_vista_reports_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action
);
