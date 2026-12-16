"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import {
  BookOpen,
  CalendarCheck,
  FolderKanban,
  CalendarClock,
  Landmark,
  LayoutDashboard,
  LineChart,
  LogOut,
  LockKeyhole,
  Menu,
  MessageSquare,
  Newspaper,
  Sparkles,
  UserCog,
  Users,
  Video,
  X,
} from "lucide-react";
import { MessagesUnreadDot } from "@/components/messages-unread-dot";
import { NotificationBell } from "@/components/notification-bell";
import { PwaRegistrar } from "@/components/pwa-registrar";
import type { PortalFeatureKey } from "@/lib/portal-features";
import styles from "./student-shell.module.css";

interface StudentShellClientProps {
  academyName: string;
  logoUrl: string | null;
  hasModuleAccess: boolean;
  basePath: string;
  querySuffix: string;
  displayName: string;
  traderId?: string;
  portalSlug?: string;
  primaryColor?: string;
  portalFeatures: Record<PortalFeatureKey, boolean>;
  showCharts?: boolean;
  children: React.ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  locked: boolean;
  featureKey?: PortalFeatureKey;
}

export function StudentShellClient({
  academyName,
  logoUrl,
  hasModuleAccess,
  basePath,
  querySuffix,
  displayName,
  traderId,
  portalSlug,
  primaryColor,
  portalFeatures,
  showCharts = false,
  children,
}: StudentShellClientProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();

  const allNavItems: NavItem[] = [
    {
      href: `${basePath}${querySuffix}`,
      label: "Dashboard",
      icon: LayoutDashboard,
      locked: false,
    },
    {
      href: `${basePath}/courses${querySuffix}`,
      label: "My Courses",
      icon: BookOpen,
      locked: false,
      featureKey: "courses",
    },
    {
      href: `${basePath}/live-classes${querySuffix}`,
      label: "Live Classes",
      icon: Video,
      locked: !hasModuleAccess,
      featureKey: "live_classes",
    },
    ...(showCharts
      ? [
          {
            href: `${basePath}/charts${querySuffix}`,
            label: "Live chart",
            icon: LineChart,
            locked: false,
          },
        ]
      : []),
    {
      href: `${basePath}/bookings${querySuffix}`,
      label: "Book a session",
      icon: CalendarCheck,
      locked: !hasModuleAccess,
      featureKey: "bookings",
    },
    {
      href: `${basePath}/bookings/sessions${querySuffix}`,
      label: "My sessions",
      icon: CalendarClock,
      locked: !hasModuleAccess,
      featureKey: "bookings",
    },
    {
      href: `${basePath}/groups${querySuffix}`,
      label: "Groups",
      icon: Users,
      locked: !hasModuleAccess,
      featureKey: "groups",
    },
    {
      href: `${basePath}/messages${querySuffix}`,
      label: "Messages",
      icon: MessageSquare,
      locked: !hasModuleAccess,
      featureKey: "messages",
    },
    {
      href: `${basePath}/community${querySuffix}`,
      label: "Community",
      icon: Sparkles,
      locked: false,
      featureKey: "community",
    },
    {
      href: `${basePath}/resources${querySuffix}`,
      label: "Resources",
      icon: BookOpen,
      locked: false,
      featureKey: "resources",
    },
    {
      href: `${basePath}/projects${querySuffix}`,
      label: "Projects",
      icon: FolderKanban,
      locked: false,
      featureKey: "projects",
    },
    {
      href: `${basePath}/articles${querySuffix}`,
      label: "Articles",
      icon: Newspaper,
      locked: false,
      featureKey: "articles",
    },
    {
      href: `${basePath}/broker${querySuffix}`,
      label: "Open Account",
      icon: Landmark,
      locked: false,
      featureKey: "broker",
    },
    {
      href: `${basePath}/account${querySuffix}`,
      label: "My account",
      icon: UserCog,
      locked: false,
    },
  ];
  const navItems = allNavItems.filter(
    (item) => !item.featureKey || portalFeatures[item.featureKey],
  );

  function isActive(href: string) {
    const hrefPath = href.split("?")[0];
    if (hrefPath === basePath || hrefPath === `${basePath}/`) {
      return pathname === basePath || pathname === `${basePath}/`;
    }
    return pathname.startsWith(hrefPath);
  }

  const avatarLetter = displayName.trim().charAt(0).toUpperCase() || "S";

  const signOutReturnTo =
    basePath === "/academy"
      ? "/login"
      : portalSlug
        ? `/portal/${portalSlug}/login`
        : "/login";

  function SidebarContent({ onLinkClick }: { onLinkClick?: () => void }) {
    return (
      <>
        <Link
          className={styles.logoRow}
          href={`${basePath}${querySuffix}`}
          onClick={onLinkClick}
        >
          {logoUrl ? (
            <Image
              alt={academyName}
              className={styles.logoImg}
              height={32}
              src={logoUrl}
              unoptimized
              width={80}
            />
          ) : null}
          <span className={styles.logoName}>{academyName}</span>
        </Link>

        <nav aria-label="Student portal" className={styles.nav}>
          {navItems.map((item) => (
            <Link
              className={`${styles.navLink} ${isActive(item.href) ? styles.navLinkActive : ""}`}
              href={item.href}
              key={item.href}
              onClick={onLinkClick}
            >
              <item.icon className={styles.navLinkIcon} size={16} />
              {item.label}
              {item.locked ? (
                <LockKeyhole className={styles.lockIcon} size={13} />
              ) : item.label === "Messages" && hasModuleAccess && traderId ? (
                <MessagesUnreadDot
                  apiPath={`/api/student/messages/unread?traderId=${traderId}`}
                  traderId={traderId}
                />
              ) : null}
            </Link>
          ))}
        </nav>

        <div className={styles.bottom}>
          <div className={styles.userRow}>
            <span className={styles.userAvatar} aria-hidden="true">{avatarLetter}</span>
            <span className={styles.userName} aria-hidden="true">{displayName}</span>
            <NotificationBell
              chartsBasePath={`${basePath}/charts`}
              messagesBasePath={`${basePath}/messages`}
              placement="up"
              querySuffix={querySuffix}
            />
          </div>
          <form action="/auth/signout" method="post">
            <input type="hidden" name="returnTo" value={signOutReturnTo} />
            <button className={styles.signoutBtn} type="submit">
              <LogOut size={16} />
              Sign out
            </button>
          </form>
        </div>
      </>
    );
  }

  return (
    <div className={styles.shell}>
      <PwaRegistrar
        portalName={academyName}
        portalSlug={portalSlug}
        primaryColor={primaryColor}
      />
      {/* Desktop sidebar */}
      <aside className={styles.sidebar}>
        <SidebarContent />
      </aside>

      {/* Mobile header */}
      <div className={styles.content}>
        <header className={styles.mobileHeader}>
          <button
            aria-label="Open navigation menu"
            className={styles.iconBtn}
            onClick={() => setDrawerOpen(true)}
            type="button"
          >
            <Menu size={22} />
          </button>
          <span className={styles.mobileLogoName}>{academyName}</span>
          <div style={{ width: 44 }} aria-hidden="true" />
        </header>

        {children}
      </div>

      {/* Mobile drawer overlay */}
      <div
        aria-hidden="true"
        className={`${styles.overlay} ${drawerOpen ? styles.overlayOpen : ""}`}
        onClick={() => setDrawerOpen(false)}
      />

      {/* Mobile drawer */}
      <aside
        aria-label="Navigation drawer"
        className={`${styles.drawer} ${drawerOpen ? styles.drawerOpen : ""}`}
      >
        <div className={styles.drawerClose}>
          <button
            aria-label="Close navigation menu"
            className={styles.iconBtn}
            onClick={() => setDrawerOpen(false)}
            type="button"
          >
            <X size={22} />
          </button>
        </div>
        <SidebarContent onLinkClick={() => setDrawerOpen(false)} />
      </aside>
    </div>
  );
}
