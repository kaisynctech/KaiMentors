"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  BookOpen,
  Building2,
  CalendarCheck,
  CalendarDays,
  FileText,
  FolderKanban,
  Gift,
  Layers3,
  LayoutDashboard,
  LineChart,
  LogOut,
  Menu,
  MessageCircle,
  Newspaper,
  ScrollText,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Repeat,
  WandSparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { MessagesUnreadDot } from "@/components/messages-unread-dot";
import { NotificationBell } from "@/components/notification-bell";
import { usePortalFeatures } from "@/components/portal-features-context";
import { ProjectsToMarkBadge } from "@/components/projects-to-mark-badge";
import { PwaRegistrar } from "@/components/pwa-registrar";
import { MENTOR_NAV_FEATURE_BY_HREF } from "@/lib/portal-features";
import styles from "./dashboard-shell.module.css";
import { DashboardBillingBanner } from "@/components/billing-banner";

interface DashboardShellProps {
  children: React.ReactNode;
  title: string;
  description: string;
  mode?: "trader" | "admin";
  userLabel?: string;
  activePath?: string;
  traderId?: string;
  portalName?: string;
  portalSlug?: string;
}

type NavEntry = readonly [label: string, href: string, icon: LucideIcon];

const traderNavigation: NavEntry[] = [
  ["Overview", "/dashboard", LayoutDashboard],
  ["Students", "/dashboard/students", Users],
  ["Student Groups", "/dashboard/groups", Layers3],
  ["Messages", "/dashboard/messages", MessageCircle],
  ["Community", "/dashboard/community", Sparkles],
  ["Courses", "/dashboard/courses", BookOpen],
  ["Progress", "/dashboard/progress", TrendingUp],
  ["Resources", "/dashboard/resources", FileText],
  ["Projects", "/dashboard/projects", FolderKanban],
  ["Articles", "/dashboard/articles", Newspaper],
  ["Subscriptions", "/dashboard/subscriptions", Repeat],
  ["Referrals", "/dashboard/referrals", Gift],
  ["Live classes", "/dashboard/live-classes", CalendarDays],
  ["Bookings", "/dashboard/bookings", CalendarCheck],
  ["Settings", "/dashboard/settings", Settings],
];

const adminNavigation: NavEntry[] = [
  ["Overview", "/admin", LayoutDashboard],
  ["Mentors", "/admin/traders", Users],
  ["Custom sites", "/admin/custom-sites", WandSparkles],
  ["Domains", "/admin/domains", ShieldCheck],
  ["Brokers", "/admin/brokers", Building2],
  ["Subscriptions", "/admin/subscriptions", FileText],
  ["Payouts", "/admin/payouts", Wallet],
  ["Audit logs", "/admin/audit-logs", ScrollText],
  ["Platform settings", "/admin/settings", Settings],
  ["My mentor workspace", "/dashboard", LayoutDashboard],
];

export function DashboardShell({
  children,
  title,
  description,
  mode = "trader",
  userLabel = "Account",
  activePath,
  traderId,
  portalName,
  portalSlug,
}: DashboardShellProps) {
  const { features, showLiveChart } = usePortalFeatures();
  const mentorNavigation = traderNavigation.filter(([, href]) => {
    const featureKey = MENTOR_NAV_FEATURE_BY_HREF[href];
    return !featureKey || features[featureKey] === true;
  });
  const liveChart: NavEntry = ["Live chart", "/dashboard/charts", LineChart];
  const navigation: NavEntry[] =
    mode === "admin"
      ? adminNavigation
      : showLiveChart
        ? mentorNavigation.flatMap((item) =>
            item[1] === "/dashboard/live-classes" ? [item, liveChart] : [item],
          )
        : mentorNavigation;
  const [mobileOpen, setMobileOpen] = useState(false);
  const signOutReturnTo =
    mode === "admin"
      ? "/login"
      : portalSlug
        ? `/portal/${portalSlug}/login`
        : "/login";

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = "";
    };
  }, [mobileOpen]);

  function navigationLinks(closeAfterNavigation = false) {
    return navigation.map(([label, href, Icon], index) => (
      <Link
        className={
          activePath
            ? activePath === href
              ? styles.active
              : ""
            : index === 0
              ? styles.active
              : ""
        }
        href={href}
        key={href}
        onClick={closeAfterNavigation ? () => setMobileOpen(false) : undefined}
      >
        <Icon size={18} />
        {label}
        {href === "/dashboard/messages" ? (
          <MessagesUnreadDot traderId={traderId} />
        ) : null}
        {href === "/dashboard/projects" && mode !== "admin" ? (
          <ProjectsToMarkBadge traderId={traderId} />
        ) : null}
      </Link>
    ));
  }

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <BrandMark
          href={mode === "admin" ? "/admin" : "/dashboard"}
          label={mode === "admin" ? "KaiMentors" : (portalName ?? "Academy")}
        />
        {mode === "admin" ? (
          <div className={styles.workspace}>
            <span>Platform console</span>
            <strong>{userLabel}</strong>
          </div>
        ) : (
          <div className={styles.workspace}>
            <span>Workspace</span>
            <strong>{portalName ?? userLabel ?? "Academy"}</strong>
          </div>
        )}
        <nav>
          {navigationLinks()}
        </nav>
        <div className={styles.secure}>
          <ShieldCheck size={18} />
          <div>
            <strong>Protected workspace</strong>
            <span>Tenant isolation enabled</span>
          </div>
        </div>
        <form action="/auth/signout" method="post">
          <input type="hidden" name="returnTo" value={signOutReturnTo} />
          <button className={styles.signout} type="submit">
            <LogOut size={17} /> Sign out
          </button>
        </form>
      </aside>
      <button
        aria-label="Close navigation menu"
        className={`${styles.mobileOverlay} ${mobileOpen ? styles.mobileOverlayOpen : ""}`}
        onClick={() => setMobileOpen(false)}
        type="button"
      />
      <aside
        aria-hidden={!mobileOpen}
        className={`${styles.mobileDrawer} ${mobileOpen ? styles.mobileDrawerOpen : ""}`}
        inert={!mobileOpen}
      >
        <div className={styles.mobileDrawerHeader}>
          <BrandMark
          href={mode === "admin" ? "/admin" : "/dashboard"}
          label={mode === "admin" ? "KaiMentors" : (portalName ?? "Academy")}
        />
          <button
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            type="button"
          >
            <X size={20} />
          </button>
        </div>
        {mode === "admin" ? (
          <div className={styles.workspace}>
            <span>Platform console</span>
            <strong>{userLabel}</strong>
          </div>
        ) : (
          <div className={styles.workspace}>
            <span>Workspace</span>
            <strong>{portalName ?? userLabel ?? "Academy"}</strong>
          </div>
        )}
        <nav>{navigationLinks(true)}</nav>
        <div className={styles.secure}>
          <ShieldCheck size={18} />
          <div>
            <strong>Protected workspace</strong>
            <span>Tenant isolation enabled</span>
          </div>
        </div>
        <form action="/auth/signout" method="post">
          <input type="hidden" name="returnTo" value={signOutReturnTo} />
          <button className={styles.signout} onClick={() => setMobileOpen(false)} type="submit">
            <LogOut size={17} /> Sign out
          </button>
        </form>
      </aside>
      <main className={styles.main}>
        <PwaRegistrar
          portalName={portalName ?? "Academy"}
          portalSlug={portalSlug}
        />
        <header className={styles.mobileHeader}>
          <BrandMark
          href={mode === "admin" ? "/admin" : "/dashboard"}
          label={mode === "admin" ? "KaiMentors" : (portalName ?? "Academy")}
        />
          <div>
            <span>{mode === "admin" ? "Admin" : "Mentor"}</span>
            <button
              aria-expanded={mobileOpen}
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              type="button"
            >
              <Menu size={20} />
            </button>
          </div>
        </header>
        <div className={styles.pageHeader}>
          <div>
            <p className="eyebrow">{mode === "admin" ? "KaiMentors platform" : "Workspace"}</p>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          <NotificationBell />
        </div>
        {mode === "admin" ? null : <DashboardBillingBanner />}
        {children}
      </main>
    </div>
  );
}
