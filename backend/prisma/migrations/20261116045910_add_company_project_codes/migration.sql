
-- =========================================================
-- EliteFlow: Company Codes, Project Codes and Task Codes
-- Safely backfill existing records before enforcing NOT NULL
-- =========================================================

BEGIN;

-- 1. Migrate old task statuses to the new enum values.
-- REVIEW    -> TESTING
-- COMPLETED -> DONE

CREATE TYPE "TaskStatus_new" AS ENUM (
  'TODO',
  'IN_PROGRESS',
  'DONE',
  'TESTING',
  'QA_VERIFIED',
  'RE_OPEN',
  'DEPLOYMENT'
);

ALTER TABLE "Task"
ALTER COLUMN "status" DROP DEFAULT;

ALTER TABLE "Task"
ALTER COLUMN "status" TYPE "TaskStatus_new"
USING (
  CASE "status"::text
    WHEN 'REVIEW' THEN 'TESTING'
    WHEN 'COMPLETED' THEN 'DONE'
    ELSE "status"::text
  END
)::"TaskStatus_new";

ALTER TYPE "TaskStatus" RENAME TO "TaskStatus_old";
ALTER TYPE "TaskStatus_new" RENAME TO "TaskStatus";
DROP TYPE "TaskStatus_old";

ALTER TABLE "Task"
ALTER COLUMN "status" SET DEFAULT 'TODO';


-- 2. Add new columns as nullable initially.

ALTER TABLE "Company"
ADD COLUMN "companyCode" TEXT;

ALTER TABLE "Project"
ADD COLUMN "projectCode" TEXT,
ADD COLUMN "taskCodePrefix" TEXT,
ADD COLUMN "taskSequence" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Task"
ADD COLUMN "reportedTo" TEXT,
ADD COLUMN "taskCode" TEXT;


-- 3. Generate name-based Company codes.
-- Example: TechHive Solutions -> THS

WITH company_words AS (
  SELECT
    c."id",
    ARRAY(
      SELECT token
      FROM regexp_split_to_table(
        regexp_replace(
          trim(c."name"),
          '([a-z])([A-Z])',
          E'\\1 \\2',
          'g'
        ),
        '[^[:alnum:]]+'
      ) WITH ORDINALITY AS words(token, ord)
      WHERE token <> ''
      ORDER BY ord
    ) AS words
  FROM "Company" c
),
company_bases AS (
  SELECT
    "id",
    COALESCE(
      NULLIF(
        CASE
          WHEN cardinality(words) = 1
            THEN upper(left(words[1], 3))
          ELSE (
            SELECT string_agg(upper(left(w.token, 1)), '' ORDER BY w.ord)
            FROM unnest(words) WITH ORDINALITY AS w(token, ord)
          )
        END,
        ''
      ),
      'CO'
    ) AS base_code
  FROM company_words
),
ranked_companies AS (
  SELECT
    "id",
    base_code,
    ROW_NUMBER() OVER (
      PARTITION BY base_code
      ORDER BY "id"
    ) AS code_number
  FROM company_bases
)
UPDATE "Company" c
SET "companyCode" =
  CASE
    WHEN r.code_number = 1 THEN r.base_code
    ELSE r.base_code || r.code_number::TEXT
  END
FROM ranked_companies r
WHERE c."id" = r."id";


-- 4. Generate name-based Project codes.
-- Example: Client Management System -> CMS
-- Codes are unique within each company.

WITH project_words AS (
  SELECT
    p."id",
    p."companyId",
    ARRAY(
      SELECT token
      FROM regexp_split_to_table(
        regexp_replace(
          trim(p."name"),
          '([a-z])([A-Z])',
          E'\\1 \\2',
          'g'
        ),
        '[^[:alnum:]]+'
      ) WITH ORDINALITY AS words(token, ord)
      WHERE token <> ''
      ORDER BY ord
    ) AS words
  FROM "Project" p
),
project_bases AS (
  SELECT
    "id",
    "companyId",
    COALESCE(
      NULLIF(
        CASE
          WHEN cardinality(words) = 1
            THEN upper(left(words[1], 3))
          ELSE (
            SELECT string_agg(upper(left(w.token, 1)), '' ORDER BY w.ord)
            FROM unnest(words) WITH ORDINALITY AS w(token, ord)
          )
        END,
        ''
      ),
      'PRJ'
    ) AS base_code
  FROM project_words
),
ranked_projects AS (
  SELECT
    "id",
    "companyId",
    base_code,
    ROW_NUMBER() OVER (
      PARTITION BY "companyId", base_code
      ORDER BY "id"
    ) AS code_number
  FROM project_bases
)
UPDATE "Project" p
SET
  "projectCode" =
    CASE
      WHEN r.code_number = 1 THEN r.base_code
      ELSE r.base_code || r.code_number::TEXT
    END,
  "taskCodePrefix" =
    CASE
      WHEN r.code_number = 1 THEN r.base_code
      ELSE r.base_code || r.code_number::TEXT
    END
FROM ranked_projects r
WHERE p."id" = r."id";


-- 5. Generate Task codes for existing tasks.
-- Example: CMS-01, CMS-02, CMS-03

WITH ranked_tasks AS (
  SELECT
    t."id",
    t."projectId",
    ROW_NUMBER() OVER (
      PARTITION BY t."projectId"
      ORDER BY t."createdAt", t."id"
    ) AS task_number
  FROM "Task" t
)
UPDATE "Task" t
SET "taskCode" =
  p."taskCodePrefix" || '-' ||
  CASE
    WHEN r.task_number < 10
      THEN '0' || r.task_number::TEXT
    ELSE r.task_number::TEXT
  END
FROM ranked_tasks r
JOIN "Project" p
  ON p."id" = r."projectId"
WHERE t."id" = r."id";


-- 6. Update each project's task sequence.

WITH task_counts AS (
  SELECT
    "projectId",
    COUNT(*)::INTEGER AS total_tasks
  FROM "Task"
  GROUP BY "projectId"
)
UPDATE "Project" p
SET "taskSequence" = COALESCE(tc.total_tasks, 0)
FROM (
  SELECT
    p2."id",
    COALESCE(tc.total_tasks, 0) AS total_tasks
  FROM "Project" p2
  LEFT JOIN task_counts tc
    ON tc."projectId" = p2."id"
) tc
WHERE p."id" = tc."id";


-- 7. Enforce required fields after backfilling.

ALTER TABLE "Company"
ALTER COLUMN "companyCode" SET NOT NULL;

ALTER TABLE "Project"
ALTER COLUMN "projectCode" SET NOT NULL,
ALTER COLUMN "taskCodePrefix" SET NOT NULL;

ALTER TABLE "Task"
ALTER COLUMN "taskCode" SET NOT NULL;


-- 8. Create unique constraints and indexes.

DROP INDEX IF EXISTS "Project_companyId_idx";

CREATE UNIQUE INDEX "Company_companyCode_key"
ON "Company"("companyCode");

CREATE UNIQUE INDEX "Project_companyId_projectCode_key"
ON "Project"("companyId", "projectCode");

CREATE INDEX "Task_reportedTo_idx"
ON "Task"("reportedTo");

CREATE UNIQUE INDEX "Task_projectId_taskCode_key"
ON "Task"("projectId", "taskCode");


-- 9. Add the Task Reporter foreign key.

ALTER TABLE "Task"
ADD CONSTRAINT "Task_reportedTo_fkey"
FOREIGN KEY ("reportedTo")
REFERENCES "User"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

COMMIT;
