"use client";

import "@/app/skills.css";

import { useState } from "react";
import { type Language, messages } from "@/lib/i18n";
import type { SkillCategory, SkillsResponse, UsedInRef, UsedInExpRef } from "@/types/portfolio";

const COLOR_VARS: Record<string, string> = {
  gold: "var(--gold)",
  terracotta: "var(--terracotta)",
  sage: "var(--sage)",
};

function getColorVar(colorKey: string): string {
  return COLOR_VARS[colorKey] ?? "var(--gold)";
}

function RelatedWork({ skills, lang }: { skills: SkillCategory["skills"]; lang: Language }) {
  const m = messages[lang];
  const projMap = new Map<string, UsedInRef>();
  const expMap = new Map<string, UsedInExpRef>();
  for (const skill of skills) {
    if (typeof skill === "string") continue;
    for (const project of skill.used_in.projects) projMap.set(project.id, project);
    for (const exp of skill.used_in.experiences) expMap.set(exp.id, exp);
  }

  const projects = [...projMap.values()];
  const experiences = [...expMap.values()];
  if (!projects.length && !experiences.length) return null;

  return (
    <div className="skills-related">
      <div className="skills-related-divider" />
      <div className="skills-related-strip">
        <div className="skills-related-col">
          <div className="skills-related-col-header">
            <span className="skills-related-col-dot" style={{ background: "var(--gold)" }} />
            {m.nav.projects}
          </div>
          {projects.length > 0 ? (
            projects.map((p) => (
              <div key={p.id} className="skills-related-item">
                <div className="skills-related-item-title">
                  {p.title}
                  {p.time_period && (
                    <span className="skills-related-item-time">{p.time_period}</span>
                  )}
                </div>
                {p.summary && (
                  <div className="skills-related-item-desc">{p.summary}</div>
                )}
              </div>
            ))
          ) : (
            <div className="skills-related-empty">{m.skills.noProjects}</div>
          )}
        </div>
        <div className="skills-related-col-divider" />
        <div className="skills-related-col">
          <div className="skills-related-col-header">
            <span className="skills-related-col-dot" style={{ background: "var(--terracotta)" }} />
            {m.nav.experience}
          </div>
          {experiences.length > 0 ? (
            experiences.map((e) => (
              <div key={e.id} className="skills-related-item">
                <div className="skills-related-item-title">{e.year} · {e.title}</div>
                {e.description && (
                  <div className="skills-related-item-desc">{e.description}</div>
                )}
              </div>
            ))
          ) : (
            <div className="skills-related-empty">{m.skills.noExperiences}</div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SkillsPage({
  serverLang, data,
}: {
  serverLang: Language;
  data: SkillsResponse;
}) {
  const m = messages[serverLang];
  const { categories, languages } = data;
  const [expandedId, setExpandedId] = useState<string | null>(null);

  return (
    <section className="skills-page" id="skills">
      <div className="skills-bg" id="skills-bg-word">
        skills
      </div>

      {/* ── Header ── */}
      <div className="skills-header reveal" data-reveal>
        <h2>
          <em>{m.skills.title}</em>
        </h2>
        <p className="skills-subtitle">
          {m.skills.expand}
        </p>
      </div>

      {/* ── Category Accordion ── */}
      <div className="skills-accordion reveal-stagger" data-reveal>
        {categories.map((cat) => {
          const isOpen = expandedId === cat.id;
          const accent = getColorVar(cat.color);

          return (
            <div
              key={cat.id}
              className={`skills-row ${isOpen ? "open" : ""}`}
              style={{ "--accent": accent } as React.CSSProperties}
            >
              {/* Collapsed header (always visible) */}
              <button
                className="skills-row-header"
                onClick={() =>
                  setExpandedId(isOpen ? null : cat.id)
                }
                aria-expanded={isOpen}
              >
                <span className="skills-row-dot" />
                <span className="skills-row-title">{cat.title}</span>
                <span className="skills-row-tags">
                  {cat.skills.map((s, i) => {
                    const name = typeof s === "string" ? s : s.name;
                    return (
                      <span key={name}>
                        {i > 0 && <span className="skills-tag-sep">·</span>}
                        <span className="skills-tag">{name}</span>
                      </span>
                    );
                  })}
                </span>
                <span className="skills-row-chevron">
                  {isOpen ? "▲" : "▶"}
                </span>
              </button>

              {/* Expanded body */}
              <div
                className="skills-row-body"
                style={{
                  maxHeight: isOpen ? "1000px" : "0px",
                  opacity: isOpen ? 1 : 0,
                }}
              >
                <div className="skills-row-inner">
                  {cat.description && (
                    <p className="skills-row-desc">{cat.description}</p>
                  )}
                  {isOpen && <RelatedWork skills={cat.skills} lang={serverLang} />}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Languages Row ── */}
      <div className="skills-lang reveal" data-reveal>
        <span className="skills-lang-label">{m.skills.languages}</span>
        <span className="skills-lang-list">
          {languages.map((l, i) => (
            <span key={l}>
              {i > 0 && <span className="skills-tag-sep">·</span>}
              <span className="skills-tag hl">{l}</span>
            </span>
          ))}
        </span>
      </div>
    </section>
  );
}
