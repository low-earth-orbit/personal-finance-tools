import type { Metadata } from "next";
import { Container } from "@mantine/core";
import Link from "next/link";
import classes from "@/components/methodology/methodology.module.css";
import { METHODOLOGY, METHODOLOGY_SLUGS } from "@/components/methodology/pages";
import Footer from "@/components/shared/Footer";
import Header from "@/components/shared/Header";

const SUMMARY = "How each calculator works, in enough detail to reproduce its results yourself.";

export const metadata: Metadata = {
  alternates: { canonical: "/methodology" },
  title: "Methodology",
  description: SUMMARY,
};

export default function MethodologyIndexPage() {
  return (
    <>
      <Header title="Methodology" subtitle={SUMMARY} showHomeLink />
      <main>
        <Container size="xl">
          <div className={classes.article}>
            <p>
              Each page stands on its own: inputs with their defaults, the steps in order, every
              formula and constant, and reference results to check against. You can follow one by
              hand, or give it to an AI assistant and ask it to rebuild the calculator.
            </p>
            <ul>
              {METHODOLOGY_SLUGS.map((slug) => (
                <li key={slug}>
                  <Link href={`/methodology/${slug}`}>{METHODOLOGY[slug].title}</Link>.{" "}
                  {METHODOLOGY[slug].summary}
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
}
