import { describe, it, expect } from "vitest";
import { renderWithMantine, screen } from "@/test-utils";
import Footer from "./Footer";

describe("Footer", () => {
  it("renders the disclaimer and the author link, and no methodology link", () => {
    renderWithMantine(<Footer />);

    expect(screen.getByText(/not financial advice/i)).toBeInTheDocument();

    // Each tool links to its own methodology; the footer also shows on the home page.
    expect(screen.queryByRole("link", { name: "Methodology" })).not.toBeInTheDocument();

    const site = screen.getByRole("link", { name: "Leo Hong" });
    expect(site).toHaveAttribute("href", "https://leohong.dev");
  });

  it("uses the theme's shared link style, not a per-link override", () => {
    renderWithMantine(<Footer />);

    const link = screen.getByRole("link", { name: "Leo Hong" });
    expect(link).toHaveAttribute("data-underline", "always");
    expect(link.getAttribute("style") ?? "").not.toMatch(/color/);
  });
});
