"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const hoverTargets =
  "a, button, input, textarea, .skill-card, .proj-row, .exp-item, .guest-note, .explore-link, .lab-input";

export function CursorScript() {
  const pathname = usePathname();

  useEffect(() => {
    const nav = document.querySelector(".site-nav");
    const scrollIndicator = document.getElementById("scroll-indicator");
    const onScroll = () => {
      const scrolled = window.scrollY > 60;
      nav?.classList.toggle("scrolled", scrolled);
      scrollIndicator?.classList.toggle("hidden", scrolled);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    let observer: IntersectionObserver | undefined;
    if ("IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      observer = new IntersectionObserver((entries, instance) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("visible");
          instance.unobserve(entry.target);
        }
      });
      // Above-the-fold content is already visible. Avoid replaying an entrance on hydration.
      document.querySelectorAll("[data-reveal]").forEach((element) => {
        if (element.getBoundingClientRect().top >= window.innerHeight) observer?.observe(element);
      });
    }

    return () => {
      window.removeEventListener("scroll", onScroll);
      observer?.disconnect();
    };
  }, [pathname]);

  useEffect(() => {
    const cursor = document.getElementById("cursor");
    const dot = document.getElementById("cursor-dot");
    if (!cursor || !dot || !matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)").matches) {
      return;
    }

    const hero = document.getElementById("hero-bg-word");
    let mouseX = 0, mouseY = 0, dotX = 0, dotY = 0;
    let frame = 0;
    const animate = () => {
      dotX += (mouseX - dotX) * 0.15;
      dotY += (mouseY - dotY) * 0.15;
      dot.style.left = dotX + "px";
      dot.style.top = dotY + "px";
      frame = Math.abs(mouseX - dotX) + Math.abs(mouseY - dotY) > 0.5
        ? requestAnimationFrame(animate) : 0;
    };
    const onMove = (event: MouseEvent) => {
      mouseX = event.clientX;
      mouseY = event.clientY;
      cursor.style.left = mouseX + "px";
      cursor.style.top = mouseY + "px";
      cursor.classList.toggle("hover", event.target instanceof Element && !!event.target.closest(hoverTargets));
      document.body.classList.add("cursor-ready");
      if (!frame) frame = requestAnimationFrame(animate);
      if (hero) {
        const x = (mouseX / window.innerWidth - 0.5) * 12;
        const y = (mouseY / window.innerHeight - 0.5) * 6;
        hero.style.transform = `translateY(-50%) translate(${x}px, ${y}px)`;
      }
    };
    document.addEventListener("mousemove", onMove);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.body.classList.remove("cursor-ready");
      cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return null;
}
