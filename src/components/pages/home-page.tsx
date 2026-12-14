"use client";

import "@/app/home.css";

import Link from "next/link";
import { useEffect, useState } from "react";
import { getDisplayStatus, type Language, messages } from "@/lib/i18n";

export function HomePage({ serverLang: lang }: { serverLang: Language }) {
  const m = messages[lang];
  const [now, setNow] = useState<Date | null>(null);
  const [visitCount, setVisitCount] = useState<number | null>(null);
  // Render the first published fact even when the client clock never starts.
  const status = getDisplayStatus(lang, now ?? new Date(0));

  useEffect(() => {
    const updateClock = () => setNow(new Date());
    const first = setTimeout(updateClock, 0);
    const timer = setInterval(updateClock, 20_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const page = "home";
    const sessionKey = "site_visit_session_id";
    const pageVisitedKey = `site_page_visited_${page}`;
    const ensureSessionId = () => {
      const existing = sessionStorage.getItem(sessionKey);
      if (existing) return existing;
      const id = crypto.randomUUID();
      sessionStorage.setItem(sessionKey, id);
      return id;
    };
    const syncVisitCounter = async () => {
      const sessionId = ensureSessionId();
      const visited = sessionStorage.getItem(pageVisitedKey) === "1";
      if (!visited) {
        const response = await fetch("/api/visits", {
          signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ page, sessionId }),
        });
        if (response.ok) {
          const data = (await response.json()) as { count?: number };
          if (typeof data.count === "number") setVisitCount(data.count);
          sessionStorage.setItem(pageVisitedKey, "1");
          return;
        }
      }
      const countResponse = await fetch(`/api/visits?page=${page}`, { signal });
      if (countResponse.ok) {
        const countData = (await countResponse.json()) as { count?: number };
        if (typeof countData.count === "number") setVisitCount(countData.count);
      }
    };
    // Storage access or the optional API may fail. The rest of the page stays usable.
    const timer = setTimeout(() => {
      syncVisitCounter().catch(() => {
        if (!signal.aborted) setVisitCount(null);
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);

  return (
    <>
      {/* ═══ HERO ═══ */}
      <section className="hero" id="hero">
        <div className="hero-bg-word" id="hero-bg-word">YAO</div>
        <div className="hero-content">
          <div className="hero-left">
            <h1>Yuanle<br /><span className="line2">Yao</span></h1>
            <p className="role">
              {m.home.tagline}
            </p>
          </div>
          <div className="hero-right">
            <span className="hero-stat"><span className="dot" /> {status.availability}</span>
            <span className="hero-stat">📍 {status.location}</span>
            <span className="hero-stat">⚡ {status.currentFocus}</span>
          </div>
        </div>
        <div className="scroll-indicator" id="scroll-indicator">
          <span>{lang === "zh" ? "向下滚动" : "Scroll"}</span>
          <div className="scroll-line" />
        </div>
      </section>

      {/* ═══ EXPLORE SECTION ═══ */}
      <section className="explore-section">
        <div className="explore-header reveal" data-reveal>
          <h2>{lang === "zh" ? "探索" : "Explore"}</h2>
          <span className="explore-updated">
            {now?.toLocaleTimeString() ?? "--:--:--"}
          </span>
        </div>
        <div className="explore-links reveal-stagger" data-reveal>
          {m.home.links.map((link, i) => (
            <Link key={link.href} href={link.href} className="explore-link">
              <div className="el-num">0{i + 1}</div>
              <div>
                <h3>{link.title}</h3>
                <p>{link.desc}</p>
              </div>
              <span className="el-arrow">→</span>
            </Link>
          ))}
        </div>
      </section>

      <div className="visit-counter">
        <span>{lang === "zh" ? "总访问量" : "Total Visits"}</span>
        <strong>{visitCount ?? "--"}</strong>
      </div>
    </>
  );
}
