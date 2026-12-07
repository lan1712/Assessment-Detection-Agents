CREATE TABLE "assignment_rubric_criteria" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"max_points" double precision NOT NULL,
	"evaluation_method" text NOT NULL,
	"levels" jsonb NOT NULL,
	CONSTRAINT "assignment_rubric_max_points_check" CHECK ("assignment_rubric_criteria"."max_points" > 0 AND "assignment_rubric_criteria"."max_points" <= 10),
	CONSTRAINT "assignment_rubric_method_check" CHECK ("assignment_rubric_criteria"."evaluation_method" IN ('sandbox', 'code_analysis'))
);
--> statement-breakpoint
CREATE TABLE "assignment_test_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"input" text NOT NULL,
	"expected_output" text NOT NULL,
	"is_sample" boolean NOT NULL,
	"weight" double precision NOT NULL,
	CONSTRAINT "assignment_test_cases_weight_check" CHECK ("assignment_test_cases"."weight" > 0 AND "assignment_test_cases"."weight" <= 100)
);
--> statement-breakpoint
CREATE TABLE "assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"statement_md" text NOT NULL,
	"languages" text[] NOT NULL,
	"starter_code" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"deadline_at" timestamp with time zone,
	"time_limit_ms" integer DEFAULT 2000 NOT NULL,
	"memory_limit_mb" integer DEFAULT 128 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assignments_time_limit_check" CHECK ("assignments"."time_limit_ms" BETWEEN 100 AND 30000),
	CONSTRAINT "assignments_memory_limit_check" CHECK ("assignments"."memory_limit_mb" BETWEEN 16 AND 512)
);
--> statement-breakpoint
ALTER TABLE "assignment_rubric_criteria" ADD CONSTRAINT "assignment_rubric_criteria_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_test_cases" ADD CONSTRAINT "assignment_test_cases_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assignment_rubric_key_unique" ON "assignment_rubric_criteria" USING btree ("assignment_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "assignment_rubric_position_unique" ON "assignment_rubric_criteria" USING btree ("assignment_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "assignment_test_cases_position_unique" ON "assignment_test_cases" USING btree ("assignment_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_teacher_code_unique" ON "assignments" USING btree ("teacher_id","code");--> statement-breakpoint
CREATE INDEX "assignments_created_at_idx" ON "assignments" USING btree ("created_at","id");