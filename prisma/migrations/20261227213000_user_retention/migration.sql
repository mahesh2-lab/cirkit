-- Create user_retention table to track daily engagement, streaks, return milestones, and churn/one-time login status
CREATE TABLE IF NOT EXISTS "user_retention" (
  "user_id" TEXT NOT NULL,
  "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_login_at" TIMESTAMPTZ(6),
  "last_active_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "active_days_count" INTEGER NOT NULL DEFAULT 1,
  "current_streak_days" INTEGER NOT NULL DEFAULT 1,
  "longest_streak_days" INTEGER NOT NULL DEFAULT 1,
  "total_logins" INTEGER NOT NULL DEFAULT 0,
  "total_sessions" INTEGER NOT NULL DEFAULT 0,
  "total_projects" INTEGER NOT NULL DEFAULT 0,
  "total_project_saves" INTEGER NOT NULL DEFAULT 0,
  "total_compiles" INTEGER NOT NULL DEFAULT 0,
  "total_publishes" INTEGER NOT NULL DEFAULT 0,
  "total_remixes" INTEGER NOT NULL DEFAULT 0,
  "total_events" INTEGER NOT NULL DEFAULT 0,
  "returned_after_day1" BOOLEAN NOT NULL DEFAULT false,
  "returned_after_day7" BOOLEAN NOT NULL DEFAULT false,
  "returned_after_day30" BOOLEAN NOT NULL DEFAULT false,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "user_retention_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "user_retention_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id")
    ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE INDEX IF NOT EXISTS "idx_user_retention_status" ON "user_retention"("status");
CREATE INDEX IF NOT EXISTS "idx_user_retention_last_seen" ON "user_retention"("last_seen_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_user_retention_active_days" ON "user_retention"("active_days_count" DESC);

-- Backfill existing users from user, session, and projects tables
WITH session_stats AS (
  SELECT
    "userId" AS user_id,
    COUNT(*)::int AS total_sessions,
    MAX("createdAt") AS last_login_at,
    ARRAY_AGG(DISTINCT ("createdAt" AT TIME ZONE 'UTC')::date) AS session_days
  FROM "session"
  GROUP BY "userId"
),
project_stats AS (
  SELECT
    "user_id",
    COUNT(*)::int AS total_projects,
    MAX("updated_at") AS last_project_at,
    COUNT(*) FILTER (WHERE "visibility" = 'PUBLIC')::int AS total_publishes,
    COUNT(*) FILTER (WHERE "forked_from_id" IS NOT NULL)::int AS total_remixes
  FROM "projects"
  WHERE "user_id" IS NOT NULL
  GROUP BY "user_id"
),
combined AS (
  SELECT
    u."id" AS user_id,
    u."createdAt" AS first_seen_at,
    GREATEST(
      u."createdAt",
      COALESCE(s.last_login_at, u."createdAt"),
      COALESCE(p.last_project_at, u."createdAt")
    ) AS last_seen_at,
    s.last_login_at,
    COALESCE(s.total_sessions, 0) AS total_sessions,
    COALESCE(p.total_projects, 0) AS total_projects,
    COALESCE(p.total_publishes, 0) AS total_publishes,
    COALESCE(p.total_remixes, 0) AS total_remixes,
    GREATEST(
      1,
      COALESCE(cardinality(s.session_days), 0)
    ) AS active_days_count
  FROM "user" u
  LEFT JOIN session_stats s ON s.user_id = u."id"
  LEFT JOIN project_stats p ON p.user_id = u."id"
)
INSERT INTO "user_retention" (
  "user_id",
  "first_seen_at",
  "last_seen_at",
  "last_login_at",
  "last_active_date",
  "active_days_count",
  "current_streak_days",
  "longest_streak_days",
  "total_logins",
  "total_sessions",
  "total_projects",
  "total_project_saves",
  "total_compiles",
  "total_publishes",
  "total_remixes",
  "total_events",
  "returned_after_day1",
  "returned_after_day7",
  "returned_after_day30",
  "status",
  "updated_at"
)
SELECT
  c.user_id,
  c.first_seen_at,
  c.last_seen_at,
  c.last_login_at,
  (c.last_seen_at AT TIME ZONE 'UTC')::date,
  c.active_days_count,
  CASE
    WHEN (NOW() AT TIME ZONE 'UTC')::date - (c.last_seen_at AT TIME ZONE 'UTC')::date <= 1 THEN LEAST(c.active_days_count, 1)
    ELSE 0
  END,
  LEAST(c.active_days_count, 1),
  c.total_sessions,
  c.total_sessions,
  c.total_projects,
  c.total_projects,
  0,
  c.total_publishes,
  c.total_remixes,
  c.total_sessions + c.total_projects,
  ((c.last_seen_at AT TIME ZONE 'UTC')::date - (c.first_seen_at AT TIME ZONE 'UTC')::date) >= 1,
  ((c.last_seen_at AT TIME ZONE 'UTC')::date - (c.first_seen_at AT TIME ZONE 'UTC')::date) >= 7,
  ((c.last_seen_at AT TIME ZONE 'UTC')::date - (c.first_seen_at AT TIME ZONE 'UTC')::date) >= 30,
  CASE
    WHEN c.active_days_count >= 3 AND (NOW() AT TIME ZONE 'UTC')::date - (c.last_seen_at AT TIME ZONE 'UTC')::date <= 2 THEN 'DAILY'
    WHEN (c.active_days_count >= 2 OR c.total_projects > 0) AND (NOW() AT TIME ZONE 'UTC')::date - (c.last_seen_at AT TIME ZONE 'UTC')::date <= 7 THEN 'ENGAGED'
    WHEN c.active_days_count <= 1 AND c.total_projects = 0 AND (NOW() AT TIME ZONE 'UTC')::date - (c.last_seen_at AT TIME ZONE 'UTC')::date >= 2 THEN 'ONE_TIME'
    WHEN (NOW() AT TIME ZONE 'UTC')::date - (c.last_seen_at AT TIME ZONE 'UTC')::date >= 30 THEN 'CHURNED'
    WHEN c.active_days_count >= 2 AND (NOW() AT TIME ZONE 'UTC')::date - (c.last_seen_at AT TIME ZONE 'UTC')::date >= 8 THEN 'AT_RISK'
    ELSE 'NEW'
  END,
  NOW()
FROM combined c
ON CONFLICT ("user_id") DO NOTHING;
