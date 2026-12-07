import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GetLeadsCard, { type LeadGenBatch } from "@/components/GetLeadsCard";
import { ToastProvider } from "@/components/ui/overlay";

/** A fake Lead Gen server: one job that is running on the first poll and done on the second. */
const fakeServer = () => {
  const calls: { path: string; method: string; key: string | null; body: string | null }[] = [];
  let polls = 0;
  const job = (status: string, extra = {}) => ({
    id: "job-1",
    status,
    stage: status === "done" ? "done" : "scraping",
    detail: status === "done" ? "2 new leads" : "Home services in Austin, TX",
    error: "",
    counts: status === "done" ? { ready: 2, scraped: 3, already_sent: 0, rejected: 1, with_email: 1 } : {},
    skipped_sources: status === "done" ? { yelp: "still blocked after 180 s" } : {},
    spec: { industry: "home_services", city: "Austin, TX" },
    atlas_list: "law",
    log: ["12:00:01 Google Maps: searching \"plumber\" in Austin, TX"],
    ...extra,
  });
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("http://127.0.0.1:8787", "");
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ path, method: init?.method ?? "GET", key: headers["X-API-Key"] ?? null, body: (init?.body as string) ?? null });
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    if (path === "/health") return ok({ ok: true, busy: false, crm_mode: "dry_run" });
    if (headers["X-API-Key"] !== "k-test") return new Response(JSON.stringify({ detail: "missing or wrong X-API-Key" }), { status: 401 });
    if (path === "/industries") return ok([{ key: "home_services", label: "Home services", atlas_list: "trades", queries: [] }, { key: "law_firms", label: "Law firms", atlas_list: "law", queries: [] }]);
    if (path === "/jobs?limit=30")
      return ok([
        job("done", { id: "night-1", acked: 0, spec: { industry: "dental_medspa", city: "Dallas, TX" }, atlas_list: "dental", counts: { ready: 40 } }),
        job("done", { id: "night-0", acked: 35, spec: { industry: "dental_medspa", city: "Houston, TX" }, atlas_list: "dental", counts: { ready: 35 } }),
      ]);
    if (path === "/jobs" && init?.method === "POST") return ok(job("queued"));
    if (path === "/jobs/job-1") return ok(job(++polls >= 2 ? "done" : "running"));
    if (path === "/jobs/job-1/leads")
      return ok({
        atlas_list: "law",
        city: "Austin, TX",
        industry: "law_firms",
        leads: [
          { index: 0, name: "Carter Law", category: "Personal injury attorney", phone: "+15125550100", phone_alt: "", email: "", email_alt: "", website: "https://carterlaw.example/", owner_name: "", street: "1 Main St", city: "Austin", state: "TX", postal_code: "78701", country: "US", rating: 4.9, reviews: 88, sources: "google_maps", maps_url: "", yelp_url: "", industry: "law_firms" },
          { index: 1, name: "Doe Legal", category: "Family law attorney", phone: "+15125550101", phone_alt: "", email: "hi@doelegal.example", email_alt: "", website: "", owner_name: "Jane Doe", street: "", city: "Austin", state: "TX", postal_code: "", country: "US", rating: "", reviews: "", sources: "google_maps", maps_url: "", yelp_url: "", industry: "law_firms" },
        ],
      });
    return new Response("{}", { status: 404 });
  });
  return { fetchMock, calls };
};

describe("Get leads card", () => {
  beforeEach(() => {
    localStorage.setItem("atlas.leadgen", JSON.stringify({ url: "http://127.0.0.1:8787", key: "k-test" }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("starts a job with the key, polls it, then hands the cleaned leads to the import", async () => {
    const { fetchMock, calls } = fakeServer();
    vi.stubGlobal("fetch", fetchMock);
    const onLeads = vi.fn<(b: LeadGenBatch) => void>();
    render(
      <ToastProvider>
        <GetLeadsCard onLeads={onLeads} />
      </ToastProvider>,
    );
    await screen.findByText("Lead Gen running");
    // A job queued overnight and not imported yet is offered; one already imported is not.
    await screen.findByText(/Dallas, TX/);
    expect(screen.queryByText(/Houston, TX/)).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "law_firms" } });
    fireEvent.change(screen.getByPlaceholderText(/Austin, TX/), { target: { value: "Austin, TX" } });
    fireEvent.click(screen.getByRole("button", { name: "Get leads" }));

    await screen.findByText(/Waiting for the browser|Searching Google Maps/);
    const start = calls.find((c) => c.path === "/jobs" && c.method === "POST")!;
    expect(start.key).toBe("k-test");
    expect(JSON.parse(start.body!)).toEqual({ industry: "law_firms", city: "Austin, TX", max_results: 100 });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });
    const button = await screen.findByRole("button", { name: /Review and import 2 leads/ });
    expect(screen.getByText(/Skipped: yelp/)).toBeTruthy();
    fireEvent.click(button);

    await waitFor(() => expect(onLeads).toHaveBeenCalledTimes(1));
    const batch = onLeads.mock.calls[0][0];
    expect(batch.listType).toBe("law");
    expect(batch.jobId).toBe("job-1");
    expect(batch.rows).toHaveLength(2);
    expect(batch.rows[0]["Company name"]).toBe("Carter Law");
    expect(batch.rows[1]["Contact name"]).toBe("Jane Doe");
    expect(batch.sourceName).toBe("Lead Gen · Law firms · Austin, TX");
  });

  it("explains when Lead Gen isn't running", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    render(
      <ToastProvider>
        <GetLeadsCard onLeads={() => undefined} autoStart={false} />
      </ToastProvider>,
    );
    await screen.findByText("Lead Gen offline");
    expect((screen.getByRole("button", { name: "Get leads" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("on local Atlas, clicking Get leads starts Lead Gen first, then searches", async () => {
    const { fetchMock, calls } = fakeServer();
    let up = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/__leadgen/start") {
          up = true;
          return new Response(JSON.stringify({ started: true }), { status: 202 });
        }
        if (!up) throw new TypeError("Failed to fetch");
        return fetchMock(url, init);
      }),
    );
    render(
      <ToastProvider>
        <GetLeadsCard onLeads={() => undefined} autoStart />
      </ToastProvider>,
    );
    await screen.findByText("Starts when you click");
    fireEvent.change(screen.getByPlaceholderText(/Austin, TX/), { target: { value: "Austin, TX" } });
    fireEvent.click(screen.getByRole("button", { name: "Get leads" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    await waitFor(() => expect(calls.some((c) => c.path === "/jobs" && c.method === "POST")).toBe(true));
    expect(calls[0].path).toBe("/health"); // it waited for Lead Gen to answer before starting the job
  });
});
