import type { Metadata } from "next";
import Header from "@/components/shared/Header";
import MethodologyLink from "@/components/shared/MethodologyLink";
import Footer from "@/components/shared/Footer";
import Notes from "@/components/withdrawal-strategies/Notes";
import WithdrawalStrategiesApp from "@/components/withdrawal-strategies/WithdrawalStrategiesApp";

export const metadata: Metadata = {
  alternates: { canonical: "/withdrawal-strategies" },
  title: "Withdrawal Strategies",
  description:
    "Compare constant dollar, floor and ceiling, dynamic spending, guardrails and variable percentage retirement withdrawals: safe starting rate, income cuts, lifetime spending and money left.",
};

export default function WithdrawalStrategiesPage() {
  return (
    <>
      <Header
        title="Withdrawal Strategies"
        subtitle="Should your retirement income stay level or bend with the markets? Compare constant dollar, floor and ceiling, dynamic spending, guardrails and variable percentage over the same markets."
        showHomeLink
        status="preview"
      />
      <main>
        <WithdrawalStrategiesApp />
        <Notes />
        <MethodologyLink tool="/withdrawal-strategies" />
      </main>
      <Footer />
    </>
  );
}
