import type { LiveStatus } from "@/types/portfolio";

export const languages = ["en", "zh"] as const;
export type Language = (typeof languages)[number];
export const fallbackLang: Language = "en";

export const currentEmployer = {
  en: "SUPCON Technology Co., Ltd.",
  zh: "中控技术有限公司",
} as const;

export function isLanguage(value: unknown): value is Language {
  return languages.some((lang) => value === lang);
}

export const messages = {
  en: {
    nav: {
      brand: "Yuanle Yao / V3",
      home: "Home",
      skills: "Skills",
      experience: "Experience",
      projects: "Projects",
      lab: "Lab",
      switch: "中文",
      openMenu: "Open menu",
      closeMenu: "Close menu",
    },
    home: {
      eyebrow: "V3 / Personal Website",
      typeLines: [
        "Hi, I'm Yuanle Yao.",
        "Full-Stack Developer + Product Builder.",
        `Currently working at ${currentEmployer.en}`,
      ],
      tagline:
        "Full-Stack Developer & Product Builder — from Melbourne to Hangzhou.",
      availability: "Current Status",
      focus: "Current Focus",
      response: "Reply Speed",
      location: "Location",
      updated: "Updated",
      exploreTitle: "Explore by Section",
      links: [
        { href: "/skills", title: "Skills", desc: "Complete skill set and technical strengths." },
        {
          href: "/experience",
          title: "Experience",
          desc: "Full timeline from study abroad to current role.",
        },
        {
          href: "/projects",
          title: "Projects",
          desc: "Project descriptions aligned with my actual work.",
        },
        { href: "/lab", title: "Lab", desc: "AI assistant and visitor interaction space." },
      ],
    },
    skills: {
      title: "Skills",
      languages: "Languages",
      expand: "Click a category to expand details",
      noProjects: "No related projects yet",
      noExperiences: "No related experiences yet",
    },
    experience: {
      title: "Experience & Education Timeline",
      subtitle:
        "A decade of learning, building, and crossing continents.",
    },
    projects: {
      title: "Project Gallery",
      subtitle: "A curated look at the work I've built — from AI vision to full-stack apps.",
      claps: "Total claps",
      live: "Live",
      repo: "Repo",
      clap: "Clap",
    },
    lab: {
      chatTitle: "Chat with Me (AI Assistant)",
      chatHint: 'Try: "What is your stack?" / "Tell me about projects" / "Education?"',
      chatInput: "Ask something...",
      ask: "Ask",
      wallTitle: "Visitor Wall",
      name: "Name (optional)",
      message: "Leave a message...",
      send: "Send",
    },
    apiStatus: {
      availabilityOpen: currentEmployer.en,
      availabilityLater: currentEmployer.en,
      focusItems: [
        `Building product features at ${currentEmployer.en}`,
        "Maintaining and iterating this personal website",
        "Continuing AI vision related technical exploration",
      ],
      responseTemplate: "Average response in {hours}h",
      locationPool: ["Hangzhou, China"],
    },
  },
  zh: {
    nav: {
      brand: "姚远乐 / V3",
      home: "首页",
      skills: "技能",
      experience: "经历",
      projects: "项目",
      lab: "实验室",
      switch: "EN",
      openMenu: "打开菜单",
      closeMenu: "关闭菜单",
    },
    home: {
      eyebrow: "V3 / 个人主页",
      typeLines: [
        "你好，我是姚远乐。",
        "全栈开发者 + 产品构建者。",
        `目前就职于${currentEmployer.zh}。`,
      ],
      tagline: "全栈开发者 & 产品构建者 — 从墨尔本到杭州。",
      availability: "当前状态",
      focus: "正在做什么",
      response: "回复速度",
      location: "所在地",
      updated: "更新于",
      exploreTitle: "按模块浏览",
      links: [
        { href: "/skills", title: "技能", desc: "完整技能内容与技术优势展示。" },
        { href: "/experience", title: "经历", desc: "完整时间线，含最新工作与研究经历。" },
        { href: "/projects", title: "项目", desc: "项目文案与实际项目经历保持一致。" },
        { href: "/lab", title: "实验室", desc: "AI 助手与访客互动区域。" },
      ],
    },
    skills: {
      title: "技能",
      languages: "语言能力",
      expand: "点击类别展开详情",
      noProjects: "暂无关联项目",
      noExperiences: "暂无关联经历",
    },
    experience: {
      title: "经历与教育时间线",
      subtitle: "跨越十年的学习、构建与成长之旅。",
    },
    projects: {
      title: "项目展示",
      subtitle: "精选项目一览 — 从 AI 视觉到全栈应用。",
      claps: "累计点赞",
      live: "预览",
      repo: "仓库",
      clap: "点赞",
    },
    lab: {
      chatTitle: "和我对话（AI 助手）",
      chatHint: '示例: “你的技术栈是什么？” / “介绍一下项目” / “你的教育背景？”',
      chatInput: "输入问题...",
      ask: "提问",
      wallTitle: "访客留言墙",
      name: "称呼（可选）",
      message: "留下你的留言...",
      send: "发送",
    },
    apiStatus: {
      availabilityOpen: `目前就职于${currentEmployer.zh}`,
      availabilityLater: `目前就职于${currentEmployer.zh}`,
      focusItems: [
        `在${currentEmployer.zh}参与产品研发`,
        "持续维护并迭代个人主页 V3",
        "继续推进 AI 视觉相关技术研究",
      ],
      responseTemplate: "平均 {hours} 小时回复",
      locationPool: ["杭州，中国"],
    },
  },
} as const;

// A local rotation of published profile facts, shared with the legacy status endpoint.
export function getDisplayStatus(locale: Language, now: Date): LiveStatus {
  const t = messages[locale].apiStatus;
  const minute = now.getUTCMinutes();
  // Keep the static render and hydration independent of the visitor's time zone.
  const hour = (now.getUTCHours() + 8) % 24;

  return {
    availability: hour >= 9 && hour <= 21 ? t.availabilityOpen : t.availabilityLater,
    currentFocus: t.focusItems[minute % t.focusItems.length],
    responseTime: t.responseTemplate.replace("{hours}", String(2 + (minute % 6))),
    location: t.locationPool[minute % t.locationPool.length],
    timestamp: now.toISOString(),
  };
}
