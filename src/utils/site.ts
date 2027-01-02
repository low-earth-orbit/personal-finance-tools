/** Production origin, used for canonical URLs, the sitemap and robots.txt. */
export const SITE_URL = "https://personal-finance-tools.leohong.dev";

/** Tool routes listed in the sitemap (the hub at "/" is added separately). */
export const TOOL_PATHS = [
  "/rent-vs-buy",
  "/retirement",
  "/glide-path",
  "/acb",
  "/allocator",
  "/swr",
  "/expected-return",
  "/withdrawal-strategies",
] as const;

type ToolPath = (typeof TOOL_PATHS)[number];
/** Tools with a public page at `/methodology/<tool>`: all but the ACB calculator. */
export type MethodologyToolPath = Exclude<ToolPath, "/acb">;
export const METHODOLOGY_TOOL_PATHS = TOOL_PATHS.filter(
  (path): path is MethodologyToolPath => path !== "/acb",
);
