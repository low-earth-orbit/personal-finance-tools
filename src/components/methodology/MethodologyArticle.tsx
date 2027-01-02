import { Container } from "@mantine/core";
import Link from "next/link";
import classes from "./methodology.module.css";
import { METHODOLOGY, type MethodologySlug } from "./pages";

/** The public, self-contained method description of one tool. */
export default function MethodologyArticle({ slug }: { slug: MethodologySlug }) {
  const sections = METHODOLOGY[slug].sections();
  return (
    <Container size="xl">
      <article className={classes.article}>
        <p>
          This page is complete on its own. It gives every input, formula, constant and random seed
          needed to rebuild the <Link href={`/${slug}`}>calculator</Link> in a spreadsheet or any
          programming language, and reference results to check against. You can also give it to an
          AI assistant and ask it to reproduce the results.
        </p>
        <nav aria-label="On this page">
          <ul className={classes.contents}>
            {sections.map(({ id, title }) => (
              <li key={id}>
                <a href={`#${id}`}>{title}</a>
              </li>
            ))}
          </ul>
        </nav>
        {sections.map(({ id, title, body }) => (
          <section key={id} aria-labelledby={id}>
            <h2 id={id}>{title}</h2>
            {body}
          </section>
        ))}
        <p>
          This describes an educational model, not financial advice. See the{" "}
          <Link href="/methodology">methodology of the other calculators</Link>.
        </p>
      </article>
    </Container>
  );
}
