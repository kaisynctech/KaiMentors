"use client";

import { useMemo, useState } from "react";
import type { ShowcaseProject } from "@/lib/project-showcase-server";
import styles from "./project-showcase.module.css";

export function ProjectShowcaseGrid({ projects }: { projects: ShowcaseProject[] }) {
  const [active, setActive] = useState("all");
  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    for (const project of projects) {
      if (!seen.has(project.category)) seen.set(project.category, project.category_label);
    }
    return [...seen.entries()];
  }, [projects]);
  const visible = active === "all" ? projects : projects.filter((project) => project.category === active);

  if (projects.length === 0) {
    return <p className={styles.empty}>No projects to show yet. Check back soon.</p>;
  }

  return (
    <>
      {categories.length > 1 ? (
        <div className={styles.filters} role="tablist">
          <button className={active === "all" ? styles.filterOn : styles.filter} onClick={() => setActive("all")} type="button">
            All ({projects.length})
          </button>
          {categories.map(([value, label]) => (
            <button className={active === value ? styles.filterOn : styles.filter} key={value} onClick={() => setActive(value)} type="button">
              {label} ({projects.filter((project) => project.category === value).length})
            </button>
          ))}
        </div>
      ) : null}
      <div className={styles.grid}>
        {visible.map((project) => (
          <article className={styles.card} key={project.id}>
            {project.thumbnail_url ? (
              // Covers come from mentor links or short-lived storage links.
              // eslint-disable-next-line @next/next/no-img-element
              <img alt={project.title} className={styles.thumb} loading="lazy" src={project.thumbnail_url} />
            ) : (
              <div className={styles.thumbEmpty} aria-hidden="true">📈</div>
            )}
            <div className={styles.body}>
              <div className={styles.meta}>
                <span>{project.category_label}</span>
                {project.featured ? <span className={styles.pinned}>Featured</span> : null}
              </div>
              <h2 className={styles.title}>{project.title}</h2>
              <p className={styles.student}>by {project.student_name}</p>
              {project.description ? <p className={styles.desc}>{project.description}</p> : null}
              {project.tools.length ? (
                <div className={styles.tools}>
                  {project.tools.map((tool) => <span key={tool}>{tool}</span>)}
                </div>
              ) : null}
              {project.live_url || project.github_url ? (
                <div className={styles.links}>
                  {project.live_url ? <a href={project.live_url} rel="noopener noreferrer" target="_blank">View ↗</a> : null}
                  {project.github_url ? <a href={project.github_url} rel="noopener noreferrer" target="_blank">More ↗</a> : null}
                </div>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
