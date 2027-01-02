import type { Metadata } from "next";
import MethodologyArticle from "@/components/methodology/MethodologyArticle";
import {
  METHODOLOGY,
  METHODOLOGY_SLUGS,
  type MethodologySlug,
} from "@/components/methodology/pages";
import Footer from "@/components/shared/Footer";
import Header from "@/components/shared/Header";

type Props = { params: Promise<{ tool: MethodologySlug }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return METHODOLOGY_SLUGS.map((tool) => ({ tool }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tool } = await params;
  const { title, summary } = METHODOLOGY[tool];
  return {
    alternates: { canonical: `/methodology/${tool}` },
    title: `Methodology: ${title}`,
    description: summary,
  };
}

export default async function ToolMethodologyPage({ params }: Props) {
  const { tool } = await params;
  const { title, summary } = METHODOLOGY[tool];
  return (
    <>
      <Header title={`Methodology: ${title}`} subtitle={summary} showHomeLink />
      <main>
        <MethodologyArticle slug={tool} />
      </main>
      <Footer />
    </>
  );
}
