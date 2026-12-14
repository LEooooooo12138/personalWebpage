import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { getDisplayStatus, languages } from "../src/lib/i18n";
import { getExperiences, getProjects, getSkills } from "../src/lib/portfolio-data";
import { GET as getStatus } from "../src/app/api/status/route";

test("language cookie chooses a static variant without changing public paths or query strings", () => {
  for (const path of ["/", "/projects", "/skills", "/experience", "/lab"]) {
    for (const cookie of ["", "lang=en", "lang=zh", "lang=unknown"]) {
      const lang = cookie === "lang=zh" ? "zh" : "en";
      const request = new NextRequest(`https://example.test${path}?q=value`, { headers: { cookie } });
      const response = proxy(request);
      const target = `https://example.test/${lang}${path === "/" ? "" : path}?q=value`;
      assert.equal(response.headers.get("x-middleware-rewrite"), target);
      assert.equal(response.headers.get("location"), null);
      assert.match(response.headers.get("vary") ?? "", /Cookie/i);
    }
  }
});

test("skill references and public project identifiers stay aligned across locales", () => {
  const ids = getProjects("en").map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const lang of languages) {
    const projects = getProjects(lang);
    const experiences = getExperiences(lang);
    assert.deepEqual(projects.map((project) => project.id), ids);
    for (const { skills } of getSkills(lang).categories) {
      for (const skill of skills) {
        if (typeof skill === "string") continue;
        for (const ref of skill.used_in.projects) {
          assert.equal(ref.title, projects.find((p) => p.id === ref.id)?.title);
        }
        for (const ref of skill.used_in.experiences) {
          assert.equal(ref.title, experiences.find((e) => e.id === ref.id)?.title);
        }
      }
    }
  }
});

test("the legacy status route and local display use the same rotation", async () => {
  for (const lang of languages) {
    const response = await getStatus(new Request(`https://example.test/api/status?lang=${lang}`));
    const status = await response.json();
    assert.deepEqual(status, getDisplayStatus(lang, new Date(status.timestamp)));
  }
});
