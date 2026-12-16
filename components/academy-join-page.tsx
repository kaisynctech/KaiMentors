import Image from "next/image";
import Link from "next/link";
import { AcademyPartnerBadge } from "@/components/academy-partner-badge";
import { StudentRegistrationForm } from "@/components/student-registration-form";
import type { AcademyEntryContext } from "@/lib/academy-entry";
import { getAcademyEntryHref } from "@/lib/academy-routes";
import { brokerAccountNoun } from "@/lib/broker-label";
import { getPortalBrandingUrl } from "@/lib/storage";
import styles from "./academy-entry.module.css";

export function AcademyJoinPage({
  customDomain = false,
  data,
  referralCode = "",
}: {
  customDomain?: boolean;
  data: AcademyEntryContext;
  referralCode?: string;
}) {
  const logo = getPortalBrandingUrl(data.portal.logo_path);
  const routeContext = { portalSlug: data.portal.slug, customDomain };
  const homeHref = getAcademyEntryHref(routeContext, "home");
  const loginHref = getAcademyEntryHref(routeContext, "login");
  const studentPortalPath = getAcademyEntryHref(routeContext, "academy");
  const isSubscription = data.portal.access_model === "subscription";
  const brokerNames = data.brokers.map((broker) => broker.name);
  const theme = {
    "--academy-primary": data.portal.primary_color,
    "--academy-accent": data.portal.accent_color,
  } as React.CSSProperties;

  return (
    <main
      className={`${styles.page}${isSubscription ? ` ${styles.pageDark}` : ""}`}
      style={theme}
    >
      <section className={styles.shell}>
        <nav className={styles.nav}>
          <Link className={styles.brand} href={homeHref}>
            <span>
              {logo ? (
                <Image
                  alt={`${data.portal.portal_name} logo`}
                  height={48}
                  src={logo}
                  unoptimized
                  width={48}
                />
              ) : (
                data.portal.portal_name.slice(0, 1)
              )}
            </span>
            <strong>{data.portal.portal_name}</strong>
          </Link>
          <div className={styles.navActions}>
            <Link href={homeHref}>← Home</Link>
            <Link className={styles.primaryNav} href={loginHref}>
              Sign In
            </Link>
          </div>
        </nav>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <p className={styles.eyebrow}>
              {isSubscription ? "Enrolment" : "Student application"}
            </p>
            <h2>{data.portal.portal_name}</h2>
            <p>
              {isSubscription
                ? "Create your account below. Returning students should use Sign In."
                : `Create your account below. After you sign in, the student dashboard will ask for your ${brokerAccountNoun(brokerNames)} and verify it. Returning students should use Sign In.`}
            </p>
          </div>
          <StudentRegistrationForm
            accessModel={data.portal.access_model}
            academyName={data.portal.portal_name}
            brokerNames={brokerNames}
            loginPath={loginHref}
            portalSlug={data.portal.slug}
            primaryColor={data.portal.primary_color}
            referralCode={referralCode}
            studentDestination={studentPortalPath}
          />
          {!isSubscription && (
            <AcademyPartnerBadge brokerNames={brokerNames} className={styles.partnerBadge} />
          )}
        </section>
      </section>
    </main>
  );
}
