import { LIST_TYPES, type ListType } from "@/config/leads";
import type { ColumnMapping } from "./importPlan";

/**
 * Client for Gllarix Lead Gen, the local scraper (atlas/leadgen, `python run_server.py`).
 * The browser talks to it on this PC; the key lives only in this browser's storage.
 * Flow: start a job → poll it → pull its leads into the normal import (dedup, opt-out, review) → ack what was imported.
 */
export interface LeadGenSettings {
  url: string;
  key: string;
}

export interface LeadGenIndustry {
  key: string;
  label: string;
  atlas_list: string;
  queries: string[];
}

export interface LeadGenJob {
  id: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  stage: string;
  detail: string;
  error: string;
  counts: { ready?: number; scraped?: number; rejected?: number; already_sent?: number; merged_records?: number; with_email?: number; per_source?: Record<string, number> };
  skipped_sources: Record<string, string>;
  spec: { industry: string; city: string };
  atlas_list: string;
  /** How many of its leads Atlas already confirmed importing (0 = not imported yet). */
  acked: number;
  finished_at: string;
  log: string[];
}

/** Finished jobs with new leads that Atlas hasn't imported yet (e.g. queued overnight), newest first. */
export const readyToImport = (jobs: LeadGenJob[]) => jobs.filter((j) => j.status === "done" && !j.acked && (j.counts.ready ?? 0) > 0);

export interface LeadGenLead {
  index: number;
  name: string;
  category: string;
  phone: string;
  phone_alt: string;
  email: string;
  email_alt: string;
  website: string;
  owner_name: string;
  street: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  rating: number | string;
  reviews: number | string;
  sources: string;
  maps_url: string;
  yelp_url: string;
  industry: string;
}

const STORE = "atlas.leadgen";
export const DEFAULT_LEADGEN: LeadGenSettings = { url: "http://127.0.0.1:8787", key: "" };

export const loadLeadGenSettings = (): LeadGenSettings => {
  try {
    return { ...DEFAULT_LEADGEN, ...(JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<LeadGenSettings>) };
  } catch {
    return DEFAULT_LEADGEN;
  }
};

export const saveLeadGenSettings = (s: LeadGenSettings) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(s));
  } catch {
    /* private window: settings last for this visit only */
  }
};

const call = async <T>(s: LeadGenSettings, path: string, init?: RequestInit): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`${s.url.replace(/\/+$/, "")}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", "X-API-Key": s.key, ...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error("Lead Gen isn't running on this PC. Start it with run_server.py, then try again.");
  }
  if (res.status === 401) throw new Error("Lead Gen refused the key. Copy LEADGEN_API_KEY from atlas/leadgen/.env into the settings.");
  if (res.status === 429) throw new Error("Lead Gen's queue is full. Wait for the running jobs to finish.");
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { detail?: unknown } | null;
    const detail = typeof body?.detail === "string" ? body.detail : Array.isArray(body?.detail) ? "Check the city and industry." : `HTTP ${res.status}`;
    throw new Error(`Lead Gen: ${detail}`);
  }
  return (await res.json()) as T;
};

export const leadGen = {
  health: (s: LeadGenSettings) => call<{ ok: boolean; busy: boolean; crm_mode: string }>(s, "/health"),
  industries: (s: LeadGenSettings) => call<LeadGenIndustry[]>(s, "/industries"),
  start: (s: LeadGenSettings, body: { industry: string; city: string; max_results?: number }) => call<LeadGenJob>(s, "/jobs", { method: "POST", body: JSON.stringify(body) }),
  job: (s: LeadGenSettings, id: string) => call<LeadGenJob>(s, `/jobs/${encodeURIComponent(id)}`),
  jobs: (s: LeadGenSettings) => call<LeadGenJob[]>(s, "/jobs?limit=30"),
  cancel: (s: LeadGenSettings, id: string) => call<LeadGenJob>(s, `/jobs/${encodeURIComponent(id)}/cancel`, { method: "POST" }),
  leads: (s: LeadGenSettings, id: string) => call<{ atlas_list: string; city: string; industry: string; leads: LeadGenLead[] }>(s, `/jobs/${encodeURIComponent(id)}/leads`),
  ack: (s: LeadGenSettings, id: string) => call<{ remembered: number }>(s, `/jobs/${encodeURIComponent(id)}/ack`, { method: "POST", body: "{}" }),
};

/** Local Atlas (vite dev) can start Lead Gen itself through leadGenPlugin; a deployed Atlas can't start programs. */
export const CAN_AUTOSTART = import.meta.env.DEV && /(^|\.)localhost$/.test(window.location.hostname);

/** Ask the local dev server to start Lead Gen, then wait until it answers (up to ~40 s). */
export const autoStartLeadGen = async (s: LeadGenSettings): Promise<void> => {
  const res = await fetch("/__leadgen/start", { method: "POST" }).catch(() => null);
  if (!res || (res.status !== 202 && res.status !== 200)) {
    const body = (await res?.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Couldn't start Lead Gen. Double-click \"Start Lead Gen.cmd\" in atlas/leadgen.");
  }
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await leadGen.health(s).then(() => true, () => false)) return;
  }
  throw new Error("Lead Gen was started but didn't answer. Double-click \"Start Lead Gen.cmd\" in atlas/leadgen to see why.");
};

export const asListType =(v: string): ListType => (LIST_TYPES as string[]).includes(v) ? (v as ListType) : "trades";

/** Columns the leads become, already mapped, so the import skips straight to review. */
export const LEADGEN_HEADERS = ["Company name", "Phone", "Website", "Email", "Contact name", "City", "State", "Country", "Industry", "Reviews", "Rating", "Notes"];
export const LEADGEN_MAPPING: ColumnMapping = {
  "Company name": "companyName",
  Phone: "phone",
  Website: "website",
  Email: "email",
  "Contact name": "contactName",
  City: "city",
  State: "region",
  Country: "country",
  Industry: "industry",
  Reviews: "reviewsCount",
  Rating: "rating",
  Notes: "notes",
};

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** One scraped lead as an import row. Nothing is invented: empty stays empty, the owner name is marked as from the website. */
export const leadToRow = (l: LeadGenLead): Record<string, string> => {
  const notes = [
    `Gllarix Lead Gen · ${l.sources || "scraped"}`,
    l.street ? `Address: ${[l.street, l.postal_code].filter(Boolean).join(", ")}` : "",
    l.phone_alt ? `Other phones: ${l.phone_alt}` : "",
    l.email_alt ? `Other emails: ${l.email_alt}` : "",
    l.owner_name ? "Contact name found on their website (unverified)" : "",
    l.maps_url ? `Maps: ${l.maps_url}` : "",
    l.yelp_url ? `Yelp: ${l.yelp_url}` : "",
  ].filter(Boolean);
  return {
    "Company name": text(l.name),
    Phone: text(l.phone),
    Website: text(l.website),
    Email: text(l.email),
    "Contact name": text(l.owner_name),
    City: text(l.city),
    State: text(l.state),
    Country: text(l.country),
    Industry: text(l.category || l.industry),
    Reviews: text(l.reviews),
    Rating: text(l.rating),
    Notes: notes.join(" · "),
  };
};

/** "Scraping · Google Maps: searching…" for the progress line. */
export const STAGE_LABEL: Record<string, string> = {
  queued: "Waiting for the browser",
  scraping: "Searching Google Maps",
  enriching: "Reading their websites for emails",
  cleaning: "Removing duplicates",
  sending: "Checking against the CRM",
  done: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};
