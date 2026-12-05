// A slug names a pair: zh-CN/<slug>.md and en/<slug>.md.
// The two "index" sources are index.md and en/index.md.
export const sections = [
  {
    zh: "开始使用",
    en: "Get started",
    slugs: ["index", "quick-start", "repositories", "troubleshooting"],
  },
  {
    zh: "本地 Git",
    en: "Local Git",
    slugs: ["repository", "changes", "history", "branches", "syncing", "worktrees", "hooks"],
  },
  {
    zh: "代码评审",
    en: "Code review",
    slugs: ["merge-requests", "review", "ai-chat"],
  },
  {
    zh: "仓库工具",
    en: "Repository tools",
    slugs: ["issues-projects", "actions-releases", "insights-findings", "repo-settings"],
  },
  {
    zh: "AI 与设置",
    en: "AI and preferences",
    slugs: ["agents-automations", "settings"],
  },
];
