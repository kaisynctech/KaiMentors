"use client";

import { useEffect, useState } from "react";
import styles from "./projects-to-mark-badge.module.css";

/** Sidebar count of student projects waiting to be marked. */
export function ProjectsToMarkBadge({ traderId }: { traderId?: string }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!traderId) return;
    let active = true;
    function load() {
      fetch("/api/project-submissions/count")
        .then((response) => (response.ok ? response.json() : { count: 0 }))
        .then(({ count: next }: { count: number }) => {
          if (active) setCount(next || 0);
        })
        .catch(() => undefined);
    }
    load();
    const interval = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [traderId]);

  if (!count) return null;
  return (
    <span aria-label={`${count} to mark`} className={styles.badge} title={`${count} to mark`}>
      {count > 99 ? "99+" : count}
    </span>
  );
}
