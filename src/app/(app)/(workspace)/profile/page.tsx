import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Calendar, CircuitBoard, Cpu, GitFork, Globe2, Pencil, Save } from "lucide-react";
import { UserAvatar } from "../../../../components/UserAvatar";
import { getCurrentSession } from "../../../../utils/auth";
import { prisma } from "../../../../lib/db";
import { BRAND_NAME } from "../../../../lib/brand";
import { getInitials } from "../../../../lib/utils";
import devicesRegistry from "../../../../../devices.json";

export const metadata: Metadata = {
  title: `Profile — ${BRAND_NAME}`,
};

const deviceNames = new Map<string, string>(
  devicesRegistry.devices.map((d) => [d.id, d.name]),
);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKS = 52;
const DAYS_PER_WEEK = 7;

const memberDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});

const dayDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function buildActivityGrid(
  dailyRows: Array<{ date: Date; count: number }>,
  fallbackDates: Date[],
): {
  counts: number[];
  labels: string[];
  monthLabels: Array<{ label: string; col: number }>;
} {
  const totalDays = WEEKS * DAYS_PER_WEEK;
  const counts = new Array<number>(totalDays).fill(0);
  const fallbackCounts = new Array<number>(totalDays).fill(0);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - (totalDays - 1));

  const dayMs = 86_400_000;
  for (const row of dailyRows) {
    const d = new Date(row.date);
    d.setUTCHours(0, 0, 0, 0);
    const diff = Math.floor((d.getTime() - start.getTime()) / dayMs);
    if (diff >= 0 && diff < totalDays) {
      counts[diff] += row.count;
    }
  }

  for (const date of fallbackDates) {
    const d = new Date(date);
    d.setUTCHours(0, 0, 0, 0);
    const diff = Math.floor((d.getTime() - start.getTime()) / dayMs);
    if (diff >= 0 && diff < totalDays) {
      fallbackCounts[diff] += 1;
    }
  }

  // Merge pre-migration project timestamps without double-counting days already tracked.
  for (let i = 0; i < totalDays; i++) {
    if (counts[i] === 0 && fallbackCounts[i] > 0) {
      counts[i] = fallbackCounts[i];
    }
  }

  const labels = Array.from({ length: totalDays }, (_, i) => {
    const date = new Date(start.getTime() + i * dayMs);
    const formatted = dayDateFormatter.format(date);
    const count = counts[i];
    return count > 0
      ? `${formatted} · ${count} ${count === 1 ? "activity" : "activities"}`
      : `${formatted} · No activity`;
  });

  const monthLabels: Array<{ label: string; col: number }> = [];
  let lastMonth = -1;
  for (let col = 0; col < WEEKS; col++) {
    const colDate = new Date(start.getTime() + col * 7 * dayMs);
    const m = colDate.getUTCMonth();
    if (m !== lastMonth) {
      monthLabels.push({ label: MONTHS[m], col });
      lastMonth = m;
    }
  }

  return { counts, labels, monthLabels };
}

function dotLevel(count: number): string {
  if (count <= 0) return "";
  if (count === 1) return " is-l1";
  if (count <= 3) return " is-l2";
  return " is-l3";
}

export default async function ProfilePage() {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  const { user } = session;

  const activityStart = new Date();
  activityStart.setUTCHours(0, 0, 0, 0);
  activityStart.setUTCDate(activityStart.getUTCDate() - (WEEKS * DAYS_PER_WEEK - 1));

  const [profile, retention, projects, dailyActivity] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { username: true, name: true, image: true, createdAt: true },
    }),
    prisma.userRetention.findUnique({
      where: { userId: user.id },
    }),
    prisma.project.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        name: true,
        visibility: true,
        updatedAt: true,
        publishedAt: true,
        parts: true,
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.$queryRaw<Array<{ date: Date; count: number }>>`
      SELECT "date", "count"
      FROM "user_daily_activity"
      WHERE "user_id" = ${user.id} AND "date" >= (${activityStart}::timestamptz AT TIME ZONE 'UTC')::date
    `.catch(() => [] as Array<{ date: Date; count: number }>),
  ]);

  const displayName = profile?.name?.trim() || user.name?.trim() || user.email.split("@")[0];
  const handle = profile?.username ? `@${profile.username}` : user.email;
  const initials = getInitials(displayName, user.email);
  const memberSince = profile?.createdAt
    ? memberDateFormatter.format(new Date(profile.createdAt))
    : "—";

  const showcaseProjects = projects.filter(
    (p) => p.visibility === "PUBLIC" && !p.id.startsWith("workspace-"),
  );

  // Aggregate top components across the user's projects
  const componentCounts = new Map<string, number>();
  for (const project of projects) {
    if (!Array.isArray(project.parts)) continue;
    for (const part of project.parts) {
      if (part && typeof part === "object" && !Array.isArray(part) && "deviceId" in part && typeof part.deviceId === "string") {
        componentCounts.set(part.deviceId, (componentCounts.get(part.deviceId) ?? 0) + 1);
      }
    }
  }
  const topComponents = Array.from(componentCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([deviceId, count]) => ({
      deviceId,
      name: deviceNames.get(deviceId) ?? deviceId,
      count,
    }));

  const activityDates = projects.flatMap((p) =>
    p.publishedAt ? [p.updatedAt, p.publishedAt] : [p.updatedAt],
  );
  const { counts: activityCounts, labels: activityLabels, monthLabels } = buildActivityGrid(
    dailyActivity,
    activityDates,
  );

  const totalProjects = projects.filter((p) => !p.id.startsWith("workspace-")).length;
  const totalCompiles = retention?.totalCompiles ?? 0;
  const longestStreak = retention?.longestStreakDays ?? 0;
  const currentStreak = retention?.currentStreakDays ?? 0;
  const totalSaves = retention?.totalProjectSaves ?? 0;
  const totalRemixes = retention?.totalRemixes ?? 0;

  return (
    <main className="cb-app-page cb-profile-page">
      <div className="cb-profile-container">
        <div className="cb-profile-topbar">
          <Link href="/settings" className="cb-profile-edit-btn">
            <Pencil size={13} strokeWidth={1.8} aria-hidden="true" />
            <span>Edit profile</span>
          </Link>
        </div>

        <header className="cb-profile-hero">
          <div className="cb-profile-avatar-wrap">
            <div className="cb-profile-avatar">
              <UserAvatar image={profile?.image ?? user.image} initials={initials} />
            </div>
          </div>
          <h1 className="cb-profile-name">{displayName}</h1>
          <p className="cb-profile-handle">{handle}</p>
        </header>

        <section className="cb-profile-stats" aria-label="Account statistics">
          <div className="cb-profile-stat">
            <strong>{totalProjects}</strong>
            <span>Projects</span>
          </div>
          <div className="cb-profile-stat">
            <strong>{totalCompiles}</strong>
            <span>Compiles</span>
          </div>
          <div className="cb-profile-stat">
            <strong>{longestStreak} {longestStreak === 1 ? "day" : "days"}</strong>
            <span>Longest streak</span>
          </div>
          <div className="cb-profile-stat">
            <strong>{currentStreak} {currentStreak === 1 ? "day" : "days"}</strong>
            <span>Current streak</span>
          </div>
        </section>

        <section className="cb-profile-section" aria-labelledby="cb-profile-showcase-heading">
          <div className="cb-profile-section-head">
            <h2 id="cb-profile-showcase-heading">Showcase</h2>
          </div>
          {showcaseProjects.length === 0 ? (
            <div className="cb-profile-showcase-empty">
              <div className="cb-profile-card-fan" aria-hidden="true">
                <span className="cb-profile-fan-card is-left">
                  <span className="cb-profile-fan-slot" />
                </span>
                <span className="cb-profile-fan-card is-right">
                  <span className="cb-profile-fan-slot" />
                </span>
                <span className="cb-profile-fan-card is-center">
                  <span className="cb-profile-fan-slot" />
                  <span className="cb-profile-fan-badge">
                    <Globe2 size={18} strokeWidth={1.8} />
                  </span>
                  <span className="cb-profile-fan-caption">Cirkit</span>
                </span>
              </div>
              <p>Feature public circuits on your profile</p>
              <Link href="/projects" className="cb-profile-pill-btn">
                Publish a project
              </Link>
            </div>
          ) : (
            <div className="cb-profile-showcase-grid">
              {showcaseProjects.slice(0, 6).map((project) => (
                <Link
                  key={project.id}
                  href={`/gallery/${encodeURIComponent(project.id)}`}
                  className="cb-profile-showcase-card"
                >
                  <CircuitBoard size={18} strokeWidth={1.7} aria-hidden="true" />
                  <span>{project.name}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="cb-profile-section" aria-labelledby="cb-profile-activity-heading">
          <div className="cb-profile-section-head">
            <h2 id="cb-profile-activity-heading">Activity</h2>
            <span className="cb-profile-section-meta">Past 12 months</span>
          </div>
          <div className="cb-profile-activity-card">
            <div className="cb-profile-activity-grid" role="img" aria-label="Circuit activity over the past 12 months">
              {Array.from({ length: WEEKS }, (_, col) => (
                <div className="cb-profile-activity-col" key={col}>
                  {Array.from({ length: DAYS_PER_WEEK }, (_, row) => {
                    const idx = col * DAYS_PER_WEEK + row;
                    const count = activityCounts[idx] ?? 0;
                    return (
                      <span
                        key={row}
                        className={`cb-profile-activity-dot${dotLevel(count)}`}
                        title={activityLabels[idx]}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="cb-profile-activity-foot">
              <div className="cb-profile-activity-months" aria-hidden="true">
                {monthLabels.map((m) => (
                  <span
                    key={`${m.label}-${m.col}`}
                    style={{ gridColumnStart: m.col + 1 }}
                  >
                    {m.label}
                  </span>
                ))}
              </div>
              <div className="cb-profile-activity-legend" aria-hidden="true">
                <span>Less</span>
                <span className="cb-profile-activity-dot" />
                <span className="cb-profile-activity-dot is-l1" />
                <span className="cb-profile-activity-dot is-l2" />
                <span className="cb-profile-activity-dot is-l3" />
                <span>More</span>
              </div>
            </div>
          </div>
        </section>

        <section className="cb-profile-section" aria-labelledby="cb-profile-components-heading">
          <div className="cb-profile-section-head">
            <h2 id="cb-profile-components-heading">Top components</h2>
          </div>
          {topComponents.length === 0 ? (
            <div className="cb-profile-empty-box">
              <Cpu size={16} strokeWidth={1.7} aria-hidden="true" />
              <p>
                No components used yet &middot; <Link href="/editor">Open editor</Link>
              </p>
            </div>
          ) : (
            <ul className="cb-profile-list-card">
              {topComponents.map((item) => {
                const maxCount = topComponents[0]?.count || 1;
                const pct = Math.max(8, Math.round((item.count / maxCount) * 100));
                return (
                  <li key={item.deviceId} className="cb-profile-list-row">
                    <span className="cb-profile-comp-name">{item.name}</span>
                    <span className="cb-profile-comp-bar" aria-hidden="true">
                      <span style={{ width: `${pct}%` }} />
                    </span>
                    <strong>{item.count}</strong>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="cb-profile-section" aria-labelledby="cb-profile-insights-heading">
          <div className="cb-profile-section-head">
            <h2 id="cb-profile-insights-heading">Insights</h2>
          </div>
          <dl className="cb-profile-insights">
            <div className="cb-profile-insight-row">
              <dt><Calendar size={14} strokeWidth={1.7} aria-hidden="true" />Member since</dt>
              <dd>{memberSince}</dd>
            </div>
            <div className="cb-profile-insight-row">
              <dt><Globe2 size={14} strokeWidth={1.7} aria-hidden="true" />Published circuits</dt>
              <dd>{showcaseProjects.length}</dd>
            </div>
            <div className="cb-profile-insight-row">
              <dt><Save size={14} strokeWidth={1.7} aria-hidden="true" />Project saves</dt>
              <dd>{totalSaves}</dd>
            </div>
            <div className="cb-profile-insight-row">
              <dt><GitFork size={14} strokeWidth={1.7} aria-hidden="true" />Remixes</dt>
              <dd>{totalRemixes}</dd>
            </div>
          </dl>
        </section>
      </div>
    </main>
  );
}
