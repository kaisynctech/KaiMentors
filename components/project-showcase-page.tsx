import Link from "next/link";
import { notFound } from "next/navigation";
import { ProjectShowcaseGrid } from "@/components/project-showcase-grid";
import { loadPublicShowcase } from "@/lib/project-showcase-server";
import styles from "./project-showcase.module.css";

/** Public "Student projects" page for any academy's website. */
export async function ProjectShowcasePage({
  portalSlug,
  homeHref,
  joinHref,
}: {
  portalSlug: string;
  homeHref: string;
  joinHref: string;
}) {
  const showcase = await loadPublicShowcase(portalSlug);
  if (!showcase || !showcase.enabled) notFound();
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.back} href={homeHref}>← {showcase.portalName}</Link>
        <p className={styles.eyebrow}>Student projects</p>
        <h1 className={styles.heading}>Work from our students</h1>
        <p className={styles.lead}>Projects our mentors have marked and approved, shared with the students&apos; permission.</p>
      </header>
      <ProjectShowcaseGrid projects={showcase.projects} />
      <footer className={styles.footer}>
        <p>Want to build work like this?</p>
        <Link className={styles.cta} href={joinHref}>Join {showcase.portalName}</Link>
      </footer>
    </main>
  );
}
