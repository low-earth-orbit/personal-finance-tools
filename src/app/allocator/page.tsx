import type { Metadata } from "next";
import AllocatorApp from "@/components/allocator/AllocatorApp";
import TaxAssumptions from "@/components/allocator/TaxAssumptions";
import Footer from "@/components/shared/Footer";
import Header from "@/components/shared/Header";
import MethodologyLink from "@/components/shared/MethodologyLink";

export const metadata: Metadata = {
  alternates: { canonical: "/allocator" },
  title: "Where to Invest: TFSA, RRSP or Non-Reg?",
  description: "Explore a tax-aware split across TFSA, RRSP, and non-registered accounts.",
};

export default function AllocatorPage() {
  return (
    <>
      <Header
        title="Where to Invest: TFSA, RRSP or Non-Reg?"
        subtitle="Split one lump sum across TFSA, RRSP and non-registered accounts, using your available room and tax rates."
        showHomeLink
        status="preview"
      />
      <main>
        <AllocatorApp />
        <TaxAssumptions />
        <MethodologyLink tool="/allocator" />
      </main>
      <Footer />
    </>
  );
}
