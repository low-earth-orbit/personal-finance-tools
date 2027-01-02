import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import sitemap from "@/app/sitemap";
import { JST_OBSERVATIONS, JST_SEG_LEN, JST_SEG_START } from "@/utils/jst/jstData";
import { METHODOLOGY_TOOL_PATHS, SITE_URL } from "@/utils/site";
import { METHODOLOGY, METHODOLOGY_SLUGS } from "./pages";
import { HISTORY_RUNS } from "./shared";

describe("methodology pages", () => {
  it("has one for every tool but ACB, listed in the sitemap", () => {
    expect(METHODOLOGY_SLUGS.map((slug) => `/${slug}`).sort()).toEqual(
      [...METHODOLOGY_TOOL_PATHS].sort(),
    );
    const urls = sitemap().map(({ url }) => url);
    for (const slug of METHODOLOGY_SLUGS) {
      expect(urls).toContain(`${SITE_URL}/methodology/${slug}`);
    }
    expect(urls).not.toContain(`${SITE_URL}/methodology/acb`);
  });

  // The repository is private: a page that points to it, or needs it, is a dead end for readers.
  it.each(METHODOLOGY_SLUGS)(
    "%s renders in full without pointing to the repository",
    (slug) => {
      const sections = METHODOLOGY[slug].sections();
      const html = renderToStaticMarkup(
        <>
          {sections.map(({ id, body }) => (
            <section key={id}>{body}</section>
          ))}
        </>,
      );
      const ids = sections.map(({ id }) => id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(expect.arrayContaining(["inputs", "check", "limits"]));
      expect(html).not.toMatch(/github|\.md\b|\.tsx?\b|\bsrc\//i);
      expect(html).not.toMatch(/NaN|undefined|Infinity|\[object/);
    },
    30_000,
  );

  it("lists the history runs in the order and lengths the sampler uses", () => {
    const lengths: number[] = [];
    for (let i = 0; i < JST_OBSERVATIONS; i += JST_SEG_LEN[i]) {
      expect(JST_SEG_START[i]).toBe(i);
      lengths.push(JST_SEG_LEN[i]);
    }
    expect(HISTORY_RUNS.map(([, first, last]) => last - first + 1)).toEqual(lengths);
  });
});
