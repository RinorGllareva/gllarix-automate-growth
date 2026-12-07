import { describe, expect, it } from "vitest";
import { SCORING } from "@/config/scoring";
import { SCRIPTS } from "@/config/scripts";
import { QUEUE } from "@/config/queue";
import { LEAD_OFFER } from "@/config/priceBook";
import { LIST_TYPES } from "@/config/leads";
import { normalizeRow, planImport } from "@/services/importPlan";
import { asListType, leadToRow, LEADGEN_MAPPING, type LeadGenLead } from "@/services/leadGen";

const lead = (over: Partial<LeadGenLead> = {}): LeadGenLead => ({
  index: 0,
  name: "Reliant Plumbing - Austin",
  category: "Plumber",
  phone: "+15126754220",
  phone_alt: "",
  email: "office@reliantplumbing.example",
  email_alt: "",
  website: "https://reliantplumbing.example/",
  owner_name: "",
  street: "12111 Menchaca Rd",
  city: "Austin",
  state: "TX",
  postal_code: "78748",
  country: "US",
  rating: 4.7,
  reviews: 1731,
  sources: "google_maps",
  maps_url: "https://www.google.com/maps/place/x",
  yelp_url: "",
  industry: "home_services",
  ...over,
});

describe("Lead Gen → import", () => {
  it("maps a scraped lead onto the import fields without inventing anything", () => {
    const row = normalizeRow(leadToRow(lead()), 1, LEADGEN_MAPPING, "US");
    expect(row.errors).toEqual([]);
    expect(row.companyName).toBe("Reliant Plumbing - Austin");
    expect(row.phone).toBe("+15126754220");
    expect(row.domain).toBe("reliantplumbing.example");
    expect(row.city).toBe("Austin");
    expect(row.reviewsCount).toBe(1731);
    expect(row.firstName).toBe("");
    expect(row.notes).toContain("12111 Menchaca Rd");
  });

  it("marks a website owner name as unverified and goes through duplicate checks", () => {
    const raw = leadToRow(lead({ owner_name: "Jane Smith" }));
    expect(raw["Contact name"]).toBe("Jane Smith");
    expect(raw.Notes).toContain("unverified");
    const rows = [normalizeRow(raw, 1, LEADGEN_MAPPING, "US"), normalizeRow(leadToRow(lead({ name: "Reliant Plumbing Austin" })), 2, LEADGEN_MAPPING, "US")];
    const plan = planImport(rows, { companies: [], suppression: [] });
    expect(plan.exact.length).toBe(1); // same phone in the batch
  });

  it("knows the new lists and falls back to trades", () => {
    expect(asListType("law")).toBe("law");
    expect(asListType("nonsense")).toBe("trades");
    for (const l of LIST_TYPES) {
      expect(SCORING.models[l].length).toBeGreaterThan(3);
      expect(SCRIPTS[l].opener).toContain("recorded");
      expect(QUEUE.cadences[QUEUE.cadenceFor[l]]).toBeTruthy();
      expect(QUEUE.windows[l].call.length).toBeGreaterThan(0);
      expect(LEAD_OFFER[l]).toBeTruthy();
    }
  });
});
