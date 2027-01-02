import type { Metadata } from "next";
import Header from "@/components/shared/Header";
import MethodologyLink from "@/components/shared/MethodologyLink";
import Footer from "@/components/shared/Footer";
import GlidePathApp from "@/components/glide-path/GlidePathApp";
import Methodology from "@/components/glide-path/Methodology";

export const metadata: Metadata = {
  alternates: { canonical: "/glide-path" },
  title: "Lifecycle Allocation",
  description:
    "Should your stock share change with age, or stay constant? A research model built on return assumptions and market history.",
};

export default function GlidePathPage() {
  return (
    <>
      <Header
        title="Lifecycle Allocation"
        subtitle="Should your stock share change with age, or stay constant? A research model that answers from your plan, return assumptions and market history."
        showHomeLink
        status="new"
      />
      <main>
        <GlidePathApp />
        <Methodology />
        <MethodologyLink tool="/glide-path" />
      </main>
      <Footer />
    </>
  );
}
