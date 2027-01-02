import type { Metadata } from "next";
import Header from "@/components/shared/Header";
import MethodologyLink from "@/components/shared/MethodologyLink";
import Footer from "@/components/shared/Footer";
import Methodology from "@/components/rent-vs-buy/Methodology";
import RentVsBuyApp from "@/components/rent-vs-buy/RentVsBuyApp";

export const metadata: Metadata = {
  alternates: { canonical: "/rent-vs-buy" },
  title: "Rent vs Buy",
  description: "A simple and sensible calculator for comparing renting vs owning a home in Canada.",
};

export default function RentVsBuyPage() {
  return (
    <>
      <Header
        title="Is it better to rent or buy?"
        subtitle="Compare the 30-year net worth of renting against buying a home in Canada, including mortgage, closing costs, property tax and investment returns."
        showHomeLink
      />
      <main>
        <RentVsBuyApp />
        <Methodology />
        <MethodologyLink tool="/rent-vs-buy" />
      </main>
      <Footer />
    </>
  );
}
