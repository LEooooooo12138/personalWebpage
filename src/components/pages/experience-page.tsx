"use client";

import "@/app/experience.css";

import { useEffect, useRef, useState } from "react";
import { messages, type Language } from "@/lib/i18n";
import type { Narrative } from "@/lib/experience-narrative";
import type { ExperienceNode } from "@/types/portfolio";
import { SkillTag } from "@/components/SkillTag";

type TimelineItem = ExperienceNode & { id: string; narrative?: Narrative };

const tickBase: React.CSSProperties = {
  position: "absolute", left: "50%", transform: "translate(-50%, -50%)",
  width: 5, height: 5, borderRadius: "50%",
  background: "var(--text-muted, #999)",
  transition: "background 0.3s, box-shadow 0.3s, width 0.3s, height 0.3s",
  zIndex: 2,
};
const tickActive: React.CSSProperties = {
  ...tickBase, background: "var(--gold, #c49b3f)", width: 7, height: 7,
  boxShadow: "0 0 6px rgba(196,155,63,0.5)",
};

function parseKeywords(note?: string): string[] {
  if (!note) return [];
  const cleaned = note.replace(/^Keyword:\s*/i, "").replace(/^关键词：\s*/, "");
  return cleaned.split(/[,，、&]\s*/).filter(Boolean).map((s) => s.trim());
}

export function ExperiencePage({
  serverLang, items,
}: {
  serverLang: Language;
  items: TimelineItem[];
}) {
  const m = messages[serverLang];
  const [activeIndex, setActiveIndex] = useState(-1);
  const [ticks, setTicks] = useState<number[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const itemsRef = useRef<HTMLDivElement>(null);
  const itemEls = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const container = itemsRef.current;
    const rows = itemEls.current.filter((row) => row !== null);
    if (!container || !rows.length) return;

    // Recalculate during scroll, expansion or font/layout changes, never on idle frames.
    let frame = 0;
    const scheduleUpdate = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const midpoint = window.innerHeight / 2;
        let active = rows.length - 1;
        while (active >= 0 && rows[active].getBoundingClientRect().top >= midpoint) active--;
        const height = container.offsetHeight || 1;
        const positions = rows.map((row) => (row.offsetTop + row.offsetHeight / 2) / height);
        setActiveIndex(active);
        setTicks((prev) =>
          prev.length === positions.length && prev.every((pos, i) => Math.abs(pos - positions[i]) < 0.001)
            ? prev : positions
        );
      });
    };
    const observer = new ResizeObserver(scheduleUpdate);
    observer.observe(container);
    rows.forEach((row) => observer.observe(row));
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    scheduleUpdate();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [items]);

  function toggle(index: number) {
    setExpanded((prev) => (prev === index ? null : index));
  }

  const progress = ticks[activeIndex] ?? 0;
  const firstYear = items[0]?.year;
  const lastYear = items[items.length - 1]?.year;

  return (
    <section className="exp-page" id="experience">
      <div className="exp-header reveal" data-reveal>
        <div className="exp-year-lg">{firstYear}→{lastYear}</div>
        <div className="exp-subtitle">{m.experience.subtitle}</div>
      </div>

      <div className="exp-timeline-wrap" ref={itemsRef}>
        {ticks.length > 0 && (
          <div className="exp-progress" aria-hidden="true">
            <div className="exp-progress-track" />
            <div className="exp-progress-fill" style={{ height: `${progress * 100}%` }} />
            {ticks.map((pos, i) => (
              <div key={i} style={{ ...(activeIndex === i ? tickActive : tickBase), top: `${pos * 100}%` }} />
            ))}
            <div className="exp-progress-thumb" style={{ top: `${progress * 100}%` }} />
          </div>
        )}

        <div className="reveal-stagger" data-reveal>
          {items.map((item, i) => {
            const keywords = parseKeywords(item.note);
            const nar = item.narrative;
            const hasDetail = !!(nar?.bullets.length || nar?.reflection);
            const itemSkills = item.skills ?? [];
            const isOpen = expanded === i;

            return (
              <div
                key={item.id}
                className={`exp-item${activeIndex === i ? " active" : ""}${isOpen ? " expanded" : ""}`}
                ref={(el) => { itemEls.current[i] = el; }}
                onClick={() => hasDetail && toggle(i)}
                role={hasDetail ? "button" : undefined}
                tabIndex={hasDetail ? 0 : undefined}
                onKeyDown={(e) => {
                  if (hasDetail && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggle(i); }
                }}
                aria-expanded={hasDetail ? isOpen : undefined}
              >
                <div className="ey">{item.year}</div>
                <div className="ec">
                  <h3>
                    {item.title}
                    {hasDetail ? <span className={`exp-chevron${isOpen ? " open" : ""}`}>▾</span> : null}
                  </h3>
                  <p>{item.description}</p>

                  {keywords.length > 0 && (
                    <div className="exp-tags">
                      {keywords.map((kw) => <span key={kw} className="exp-tag">{kw}</span>)}
                    </div>
                  )}

                  {itemSkills.length > 0 && (
                    <div className="exp-tech-tags">
                      {itemSkills.map((s) => (
                        <SkillTag key={s.name} name={s.name} color={s.color} size="sm" category={s.category || undefined} />
                      ))}
                    </div>
                  )}

                  {hasDetail && nar && (
                    <div className="exp-detail">
                      <ul className="exp-bullets">
                        {nar.bullets.map((b, j) => <li key={j}>{b}</li>)}
                      </ul>

                      <div className="exp-snapshot">
                        <span>{nar.city}</span>
                        <span className="exp-snap-theme">{nar.theme}</span>
                        <span className="exp-snap-change">{nar.change}</span>
                      </div>

                      <blockquote className="exp-reflection">
                        <p>{nar.reflection}</p>
                      </blockquote>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
