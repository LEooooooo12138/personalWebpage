"use client";

import "@/app/projects.css";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { type Language, messages } from "@/lib/i18n";
import type { ProjectEntry } from "@/lib/portfolio-data";
import { createClapQueue, emptyClaps } from "@/lib/clap-queue";
import { postInteraction } from "@/lib/post-interaction";
import { SkillTag } from "@/components/SkillTag";

const CLAP_STORAGE_KEY = "project_clapped";

/* ── Inline hand SVG ── */
function HandIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3m0 0l2.7-6.3A2 2 0 0 1 11.5 3c.6 0 1.1.5 1.1 1.1V9h6.5a2 2 0 0 1 2 2l-1.7 8.5A2 2 0 0 1 17.5 22H7" />
    </svg>
  );
}

// Keep in-flight batches alive across client navigation, never across server requests.
const queues = new Map<string, ReturnType<typeof createClapQueue>>();

function readClapHistory(): Record<string, boolean> {
  try {
    const history = JSON.parse(localStorage.getItem(CLAP_STORAGE_KEY) ?? "{}");
    if (history && typeof history === "object" && !Array.isArray(history)) return history;
  } catch { /* Local storage may be disabled. */ }
  return {};
}

function clapSession(id: string) {
  try {
    return { storage: window.sessionStorage, key: `project_claps_confirmed:${id}` };
  } catch {
    return undefined;
  }
}

function queueFor(id: string) {
  const existing = queues.get(id);
  if (existing) return existing;

  const isBrowser = typeof window !== "undefined";
  const queue = createClapQueue(async (batch) => {
    const result = await postInteraction<{ id: string; claps: number }>(
      `/api/projects/${encodeURIComponent(id)}/clap`, batch,
    );
    if (result.id !== id || !Number.isSafeInteger(result.claps) || result.claps < 0) {
      throw new Error("Invalid clap response");
    }
    try {
      localStorage.setItem(CLAP_STORAGE_KEY, JSON.stringify({ ...readClapHistory(), [id]: true }));
    } catch { /* Remembering the button style is optional. */ }
    return result.claps;
  }, isBrowser && readClapHistory()[id] === true, isBrowser ? clapSession(id) : undefined);
  if (isBrowser) {
    queues.set(id, queue);
    // A user may leave the projects route and close the tab before a POST settles.
    queue.subscribe(() => {
      if (queue.getSnapshot().pending) window.addEventListener("pagehide", queue.flushOnPageHide);
      else window.removeEventListener("pagehide", queue.flushOnPageHide);
    });
  }
  return queue;
}

function ClapButton({ id, label, lang }: { id: string; label: string; lang: Language }) {
  const [queue] = useState(() => queueFor(id));
  const { confirmed, pending, clapped, failed } = useSyncExternalStore(
    queue.subscribe, queue.getSnapshot, () => emptyClaps,
  );
  const [particles, setParticles] = useState<number[]>([]);
  const particleId = useRef(0);
  const hold = useRef<ReturnType<typeof setInterval> | null>(null);

  function clap() {
    const particle = ++particleId.current;
    setParticles((previous) => [...previous.slice(-4), particle]);
    queue.add();
  }

  const release = useCallback(() => {
    if (hold.current !== null) clearInterval(hold.current);
    hold.current = null;
    queue.flush();
  }, [queue]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) release();
    };
    window.addEventListener("blur", release);
    window.addEventListener("pagehide", release);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      release();
      window.removeEventListener("blur", release);
      window.removeEventListener("pagehide", release);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [release]);

  const active = clapped || pending > 0;
  const count = confirmed === null ? (pending ? `+${pending}` : "—") : confirmed + pending;
  return (
    <div className="proj-clap-area">
      {particles.map((particle) => (
        <span key={particle} aria-hidden="true" className="clap-particle"
          onAnimationEnd={() => setParticles((prev) => prev.filter((value) => value !== particle))}>
          +1
        </span>
      ))}
      <button
        type="button"
        className={clsx("clap-btn", active && "clapped")}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || hold.current !== null) return;
          clap();
          hold.current = setInterval(clap, 150);
        }}
        onPointerUp={release}
        onPointerLeave={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
        onClick={(event) => {
          // Keyboard and assistive activation have no preceding pointer down.
          if (event.detail === 0) {
            clap();
            release();
          }
        }}
        aria-label={label}
      >
        <span className={clsx("clap-icon", active && "clapped")}><HandIcon /></span>
      </button>
      <span key={`count-${particles[particles.length - 1] ?? "idle"}`} aria-busy={pending > 0}
        className={clsx("clap-count", particles.length > 0 && "bump")}>
        {count}
      </span>
      {failed && (
        <span className="clap-error" role="status">
          {lang === "zh" ? "部分点赞未能确认" : "Some claps could not be confirmed"}
        </span>
      )}
    </div>
  );
}

type DisplayProject = Pick<ProjectEntry, "id" | "title" | "summary" | "skills" | "repoUrl" | "videoHint">;

export function ProjectsPage({ serverLang: lang, projects }: { serverLang: Language; projects: DisplayProject[] }) {
  const m = messages[lang];

  useEffect(() => {
    const controller = new AbortController();
    async function loadClaps() {
      try {
        const response = await fetch("/api/projects/claps", { signal: controller.signal });
        if (!response.ok) return;
        const counts: Record<string, number> = await response.json();
        if (controller.signal.aborted) return;
        for (const project of projects) queueFor(project.id).receiveCount(counts[project.id]);
      } catch { /* A missing count leaves the static project content intact. */ }
    }
    void loadClaps();
    return () => controller.abort();
  }, [projects]);

  return (
    <section className="projects-page" id="projects">
      <div className="proj-header reveal" data-reveal>
        <h2>{m.projects.title}</h2>
        <p>{m.projects.subtitle}</p>
      </div>

      <div className="proj-list reveal-stagger" data-reveal>
        {projects.map((project, index) => (
          <div key={project.id} className="proj-row">
            <span className="num">{String(index + 1).padStart(2, "0")}</span>
            <div className="proj-content">
              <div className="proj-toprow">
                <h3>{project.title}</h3>
                <ClapButton id={project.id} label={`${m.projects.clap} · ${project.title}`} lang={lang} />
              </div>
              <p className="summary">{project.summary}</p>
              <div className="proj-meta">
                {project.skills.map((skill) => (
                  <SkillTag key={skill.name} name={skill.name} color={skill.color}
                    size="sm" category={skill.category || undefined} />
                ))}
                {project.repoUrl ? (
                  <a href={project.repoUrl} target="_blank" rel="noopener noreferrer" className="hint hint-link">
                    {project.videoHint}
                  </a>
                ) : (
                  <span className="hint">{project.videoHint}</span>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
