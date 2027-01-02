import type { TOOL_PATHS } from "@/utils/site";
import { acbSections } from "./content/acb";
import { allocatorSections } from "./content/allocator";
import { expectedReturnSections } from "./content/expectedReturn";
import { glidePathSections } from "./content/glidePath";
import { rentVsBuySections } from "./content/rentVsBuy";
import { retirementSections } from "./content/retirement";
import { swrSections } from "./content/swr";
import { withdrawalStrategiesSections } from "./content/withdrawalStrategies";
import type { SectionDef } from "./parts";

type ToolSlug = (typeof TOOL_PATHS)[number] extends `/${infer Slug}` ? Slug : never;

export interface MethodologyDoc {
  /** The tool's name, as on its own page. */
  title: string;
  summary: string;
  /** Builds the page; the reference tables in it run the tool's engine. */
  sections: () => SectionDef[];
}

/** Public methodology pages, one per tool; a tool without one fails the type check. */
export const METHODOLOGY: Record<ToolSlug, MethodologyDoc> = {
  "rent-vs-buy": {
    title: "Rent vs Buy",
    summary:
      "How the net worth of a renter and a buyer is compared over 10,000 simulated housing and investment markets.",
    sections: rentVsBuySections,
  },
  retirement: {
    title: "When Can I Retire?",
    summary:
      "How savings, CPP, OAS and a pension are turned into the earliest age at which your money lasts.",
    sections: retirementSections,
  },
  "glide-path": {
    title: "Lifecycle Allocation",
    summary: "How the stock share at each age is chosen, and when a simpler mix does as well.",
    sections: glidePathSections,
  },
  acb: {
    title: "ACB Calculator",
    summary: "How the adjusted cost base of your holdings is built from brokerage files.",
    sections: acbSections,
  },
  allocator: {
    title: "Where to Invest: TFSA, RRSP or Non-Reg?",
    summary: "How a lump sum is split between accounts for the highest value after tax.",
    sections: allocatorSections,
  },
  swr: {
    title: "Safe Withdrawal Rates",
    summary:
      "How the highest sustainable withdrawal is found for each stock/bond mix and retirement length.",
    sections: swrSections,
  },
  "expected-return": {
    title: "Expected Stock Returns",
    summary: "How five views of long-run stock returns are worked out and blended.",
    sections: expectedReturnSections,
  },
  "withdrawal-strategies": {
    title: "Withdrawal Strategies",
    summary: "How five ways of taking retirement income are run over the same simulated markets.",
    sections: withdrawalStrategiesSections,
  },
};

export type MethodologySlug = ToolSlug;

export const METHODOLOGY_SLUGS = Object.keys(METHODOLOGY) as MethodologySlug[];
