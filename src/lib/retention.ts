import { prisma } from "./db";

export type RetentionEventType =
  | "signup"
  | "login"
  | "visit"
  | "project_save"
  | "compile"
  | "publish"
  | "remix";

export type RetentionStatus =
  | "DAILY"
  | "ENGAGED"
  | "NEW"
  | "ONE_TIME"
  | "AT_RISK"
  | "CHURNED";

const MS_PER_DAY = 86_400_000;

function utcDateOnly(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function diffUtcDays(later: Date, earlier: Date): number {
  return Math.round((utcDateOnly(later).getTime() - utcDateOnly(earlier).getTime()) / MS_PER_DAY);
}

export function computeRetentionStatus(input: {
  activeDaysCount: number;
  currentStreakDays: number;
  totalProjectSaves: number;
  totalCompiles: number;
  daysSinceLastSeen: number;
}): RetentionStatus {
  const {
    activeDaysCount,
    currentStreakDays,
    totalProjectSaves,
    totalCompiles,
    daysSinceLastSeen,
  } = input;

  if (
    (activeDaysCount >= 3 || currentStreakDays >= 3) &&
    daysSinceLastSeen <= 2
  ) {
    return "DAILY";
  }

  if (
    (activeDaysCount >= 2 || totalProjectSaves > 0 || totalCompiles > 0) &&
    daysSinceLastSeen <= 7
  ) {
    return "ENGAGED";
  }

  if (
    activeDaysCount <= 1 &&
    totalProjectSaves === 0 &&
    totalCompiles === 0 &&
    daysSinceLastSeen >= 2
  ) {
    return "ONE_TIME";
  }

  if (daysSinceLastSeen >= 30) {
    return "CHURNED";
  }

  if (activeDaysCount >= 2 && daysSinceLastSeen >= 8) {
    return "AT_RISK";
  }

  return "NEW";
}

/**
 * Atomically upserts a user's `user_retention` row using PostgreSQL
 * `INSERT ... ON CONFLICT DO UPDATE` so concurrent requests never race
 * (`P2002`) or drop counter increments. Never throws.
 */
export async function recordUserActivity(
  userId: string | null | undefined,
  event: RetentionEventType,
  at: Date = new Date()
): Promise<void> {
  if (!userId) return;
  try {
    const loginInc = event === "login" || event === "signup" ? 1 : 0;
    const isLoginTimestamp = event === "login" || event === "signup";
    const saveInc = event === "project_save" ? 1 : 0;
    const compileInc = event === "compile" ? 1 : 0;
    const publishInc = event === "publish" ? 1 : 0;
    const remixInc = event === "remix" ? 1 : 0;
    const isVisit = event === "visit";
    const initStatus = computeRetentionStatus({
      activeDaysCount: 1,
      currentStreakDays: 1,
      totalProjectSaves: saveInc,
      totalCompiles: compileInc,
      daysSinceLastSeen: 0,
    });

    await prisma.$executeRaw`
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
      VALUES (
        ${userId},
        ${at},
        ${at},
        ${isLoginTimestamp ? at : null},
        (${at}::timestamptz AT TIME ZONE 'UTC')::date,
        1,
        1,
        1,
        ${loginInc},
        ${loginInc},
        (SELECT COUNT(*)::int FROM "projects" WHERE "user_id" = ${userId}),
        ${saveInc},
        ${compileInc},
        ${publishInc},
        ${remixInc},
        1,
        false,
        false,
        false,
        ${initStatus},
        ${at}
      )
      ON CONFLICT ("user_id") DO UPDATE SET
        "last_seen_at" = GREATEST("user_retention"."last_seen_at", EXCLUDED."last_seen_at"),
        "last_login_at" = CASE
          WHEN ${isLoginTimestamp} THEN EXCLUDED."last_login_at"
          ELSE "user_retention"."last_login_at"
        END,
        "last_active_date" = GREATEST("user_retention"."last_active_date", EXCLUDED."last_active_date"),
        "active_days_count" = "user_retention"."active_days_count" + CASE
          WHEN EXCLUDED."last_active_date" > "user_retention"."last_active_date" THEN 1
          ELSE 0
        END,
        "current_streak_days" = CASE
          WHEN EXCLUDED."last_active_date" - "user_retention"."last_active_date" = 1 THEN "user_retention"."current_streak_days" + 1
          WHEN EXCLUDED."last_active_date" - "user_retention"."last_active_date" > 1 THEN 1
          ELSE GREATEST(1, "user_retention"."current_streak_days")
        END,
        "longest_streak_days" = GREATEST(
          "user_retention"."longest_streak_days",
          CASE
            WHEN EXCLUDED."last_active_date" - "user_retention"."last_active_date" = 1 THEN "user_retention"."current_streak_days" + 1
            WHEN EXCLUDED."last_active_date" - "user_retention"."last_active_date" > 1 THEN 1
            ELSE GREATEST(1, "user_retention"."current_streak_days")
          END
        ),
        "total_logins" = "user_retention"."total_logins" + ${loginInc},
        "total_sessions" = "user_retention"."total_sessions" + ${loginInc},
        "total_projects" = CASE
          WHEN ${saveInc + remixInc} > 0 THEN (SELECT COUNT(*)::int FROM "projects" WHERE "user_id" = ${userId})
          ELSE "user_retention"."total_projects"
        END,
        "total_project_saves" = "user_retention"."total_project_saves" + ${saveInc},
        "total_compiles" = "user_retention"."total_compiles" + ${compileInc},
        "total_publishes" = "user_retention"."total_publishes" + ${publishInc},
        "total_remixes" = "user_retention"."total_remixes" + ${remixInc},
        "total_events" = "user_retention"."total_events" + 1,
        "returned_after_day1" = "user_retention"."returned_after_day1" OR (
          EXCLUDED."last_active_date" - ("user_retention"."first_seen_at" AT TIME ZONE 'UTC')::date >= 1
        ),
        "returned_after_day7" = "user_retention"."returned_after_day7" OR (
          EXCLUDED."last_active_date" - ("user_retention"."first_seen_at" AT TIME ZONE 'UTC')::date >= 7
        ),
        "returned_after_day30" = "user_retention"."returned_after_day30" OR (
          EXCLUDED."last_active_date" - ("user_retention"."first_seen_at" AT TIME ZONE 'UTC')::date >= 30
        ),
        "status" = CASE
          WHEN (
            ("user_retention"."active_days_count" + CASE WHEN EXCLUDED."last_active_date" > "user_retention"."last_active_date" THEN 1 ELSE 0 END) >= 3
            OR (CASE WHEN EXCLUDED."last_active_date" - "user_retention"."last_active_date" = 1 THEN "user_retention"."current_streak_days" + 1 ELSE 1 END) >= 3
          ) THEN 'DAILY'
          ELSE 'ENGAGED'
        END,
        "updated_at" = EXCLUDED."updated_at"
      WHERE NOT (
        ${isVisit}
        AND EXCLUDED."last_active_date" = "user_retention"."last_active_date"
        AND (EXTRACT(EPOCH FROM (EXCLUDED."last_seen_at" - "user_retention"."last_seen_at")) < 300)
      );
    `;

    if (!isVisit) {
      await prisma.$executeRaw`
        INSERT INTO "user_daily_activity" ("user_id", "date", "count", "updated_at")
        VALUES (${userId}, (${at}::timestamptz AT TIME ZONE 'UTC')::date, 1, ${at})
        ON CONFLICT ("user_id", "date") DO UPDATE SET
          "count" = "user_daily_activity"."count" + 1,
          "updated_at" = EXCLUDED."updated_at";
      `;
    }
  } catch (err) {
    console.warn("Failed to record user retention activity:", err);
  }
}

/**
 * Loads all retention rows with freshly computed `status` values based on
 * current wall-clock time so idle users accurately appear as ONE_TIME, AT_RISK,
 * or CHURNED even when they have stopped triggering events.
 */
export async function getRetentionOverview(now: Date = new Date()) {
  const rawRows = await prisma.userRetention.findMany({
    include: {
      user: { select: { id: true, name: true, email: true, username: true, createdAt: true } },
    },
    orderBy: [{ lastSeenAt: "desc" }],
  });

  const counts: Record<RetentionStatus, number> = {
    DAILY: 0,
    ENGAGED: 0,
    NEW: 0,
    ONE_TIME: 0,
    AT_RISK: 0,
    CHURNED: 0,
  };

  const rows = rawRows.map((row) => {
    const daysSinceLastSeen = Math.max(0, diffUtcDays(now, row.lastSeenAt));
    const liveStatus = computeRetentionStatus({
      activeDaysCount: row.activeDaysCount,
      currentStreakDays: daysSinceLastSeen <= 1 ? row.currentStreakDays : 0,
      totalProjectSaves: row.totalProjectSaves,
      totalCompiles: row.totalCompiles,
      daysSinceLastSeen,
    });
    counts[liveStatus]++;
    return { ...row, status: liveStatus, daysSinceLastSeen };
  });

  return { totalUsers: rows.length, counts, rows };
}
