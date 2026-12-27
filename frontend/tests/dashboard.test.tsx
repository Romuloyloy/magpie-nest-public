import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Inspect } from "../src/Inspect";
import { App } from "../src/App";
import type { Incident, Report } from "../src/api";

const time = "2026-01-01T11:00:00Z";
const incident: Incident = {
  id: "case-A",
  occurred_at: time,
  service_candidates: ["checkout"],
  observations: [
    { id: "E1", at: time, service: "checkout", kind: "event", text: "Checkout outage" },
  ],
};
const report: Report = {
  id: "report-A",
  incident_id: incident.id,
  created_at: time,
  severity: "critical",
  affected_service: "checkout",
  classification_sources: ["obs"],
  status: "answered",
  reviewed: false,
  reason: null,
  diagnosis: { text: "Pool exhausted", citations: ["obs"] },
  recommendation: { text: "Review active connections", citations: ["doc"] },
  sources: [
    { id: "obs", kind: "observation", reference: "E1", excerpt: "Checkout outage", revision: null },
    { id: "doc", kind: "runbook", reference: "R1", excerpt: "Check the pool", revision: "v1" },
  ],
};
const summary = { id: incident.id, occurred_at: time, latest_report_id: report.id };
const catalog = { scenarios: ["checkout", "telemetry"], model: "fake" };
const fault = { message: "Model unavailable", incident_id: incident.id };
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const results = (...responses: unknown[]) => {
  const request = vi.fn();
  for (const item of responses) {
    request.mockResolvedValueOnce(Response.json(item, { status: item === fault ? 503 : 200 }));
  }
  vi.stubGlobal("fetch", request);
  render(<App initialStudio={false} />);
  return request;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("generates an incident, resolves a citation and records review", async () => {
  const request = results(
    catalog,
    { items: [] },
    { incident, report },
    { items: [summary] },
    { ...report, reviewed: true },
  );
  screen.getByRole("status");
  await screen.findByText("Start with a synthetic incident");
  click("Generate & analyze");
  await screen.findByText("Pool exhausted");
  expect(request).toHaveBeenNthCalledWith(
    3,
    "/api/v1/incidents",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ scenario: "checkout", seed: 0 }),
    }),
  );
  const link = screen.getByRole("link", { name: "View source 2, R1" });
  const target = document.getElementById(link.getAttribute("href")?.slice(1) ?? "");
  expect(target?.textContent).toContain("Check the pool");
  await waitFor(() => expect(button("Mark reviewed").hasAttribute("disabled")).toBe(false));
  click("Mark reviewed");
  await screen.findByRole("button", { name: "Reviewed" });
  expect(request).toHaveBeenLastCalledWith(
    "/api/v1/reports/report-A",
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ reviewed: true }) }),
  );
});

it("distinguishes an outage from abstention and restores the previous report", async () => {
  const gap = {
    ...report,
    id: "report-B",
    status: "abstained",
    reason: "Missing context",
    diagnosis: null,
    recommendation: null,
  };
  const request = results(
    catalog,
    { items: [summary] },
    { incident, reports: [report] },
    fault,
    gap,
    { items: [summary] },
  );
  await screen.findByText("Pool exhausted");
  click("Analyze again");
  expect((await screen.findByRole("alert")).textContent).toBe("Model unavailable");
  screen.getByText("Pool exhausted");
  click("Analyze again");
  await screen.findByText("Missing context");
  expect(screen.queryByText("Recommended check")).toBeNull();
  expect(request).toHaveBeenNthCalledWith(
    5,
    "/api/v1/incidents/case-A/analyses",
    expect.objectContaining({ method: "POST" }),
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Report" }), {
    target: { value: report.id },
  });
  screen.getByText("Pool exhausted");
});

it("shows the stored incident after an initial analysis error and allows retry", async () => {
  results(
    catalog,
    { items: [] },
    fault,
    { items: [{ ...summary, latest_report_id: null }] },
    { incident, reports: [] },
    report,
    { items: [summary] },
  );
  await screen.findByText("Start with a synthetic incident");
  click("Generate & analyze");
  await screen.findByRole("button", { name: "Retry analysis" });
  click("Retry analysis");
  await screen.findByText("Pool exhausted");
});

it("rejects unrelated files before making an import request", async () => {
  const request = results(catalog, { items: [] });
  await screen.findByText("Start with a synthetic incident");
  fireEvent.change(screen.getByLabelText("Synthetic JSON file"), {
    target: { files: [new File(["test"], "invalid.txt")] },
  });
  await screen.findByRole("alert");
  expect(request).toHaveBeenCalledTimes(2);
});

it("distinguishes empty and measured evaluation states", async () => {
  results(
    catalog,
    { items: [] },
    { rows: [] },
    {
      rows: [
        {
          model: "test fixture",
          split: "heldout",
          rag: true,
          cases: 3,
          errors: 1,
          coverage: 2 / 3,
          accuracy: 2 / 3,
          seconds: 1.5,
        },
      ],
    },
  );
  await screen.findByText("Start with a synthetic incident");
  click("Evaluation");
  await screen.findByText(/No evaluation runs saved/);
  click("Refresh");
  await screen.findByText("66.7%");
  screen.getByText("1.50");
  screen.getByText("2 / 3");
  screen.getByText("Held out");
});

it("explains the selected scenario without generating anything", async () => {
  const request = results(catalog, { items: [] });
  await screen.findByText(/Checkout handles baskets/);
  const guide = screen.getByText("How the demo works").closest("details");
  expect(guide?.open).toBe(false);
  fireEvent.click(screen.getByText("How the demo works"));
  expect(guide?.open).toBe(true);
  expect(screen.getByLabelText("Seed").getAttribute("aria-describedby")).toBe("seed-help");
  fireEvent.change(screen.getByLabelText("Scenario"), { target: { value: "telemetry" } });
  await screen.findByText(/Telemetry collects monitoring signals/);
  expect(request).toHaveBeenCalledTimes(2);
});

it("distinguishes historical reports from captured requests", () => {
  const view = render(<Inspect incident={incident} report={report} />);
  expect(screen.getByText(/Historical report\./)).toBeTruthy();
  const captured: Report = { ...report, inspection: {
    mode: "ollama", payload: { prompt: "Synthetic prompt", options: {} }, output: { diagnosis: "Model draft" },
  } };
  view.rerender(<Inspect incident={incident} report={captured} />);
  expect(screen.getByText("Synthetic prompt")).toBeTruthy();
  expect(screen.getByText(/Model draft/)).toBeTruthy();
  expect(screen.getByText(/Review active connections/)).toBeTruthy();
});

it("renames only the selected saved incident from the visible list controls", async () => {
  const second = { ...summary, id: "case-B", latest_report_id: null };
  const title = "Retry";
  const request = results(
    catalog,
    { items: [summary, second] },
    { incident, reports: [report] },
    { incident: { ...incident, id: second.id }, reports: [] },
    { title },
    { items: [summary, { ...second, title }] },
  );
  await screen.findByRole("region", { name: "Selected incident case-A" });
  fireEvent.click(screen.getByRole("button", { name: /case-B/ }));
  await screen.findByRole("region", { name: "Selected incident case-B" });
  click("Rename");
  fireEvent.change(screen.getByLabelText(/Fictional title/), { target: { value: title } });
  click("Save title");
  await screen.findByRole("button", { name: /Retry.*UTC/ });
  expect(request).toHaveBeenCalledWith(
    "/api/v1/incidents/case-B",
    expect.objectContaining({ method: "PATCH", body: JSON.stringify({ title }) }),
  );
});


it.each([
  ["{invalid", "not valid JSON"],
  ["{}", "missing incident fields"],
])("explains import failure for %s and restores keyboard focus", async (text, reason) => {
  const request = results(catalog, { items: [] });
  await screen.findByText("Start with a synthetic incident");
  const file = {name:"fixture.json",size:text.length,text: async () => text};
  fireEvent.change(screen.getByLabelText("Synthetic JSON file"), {target:{files:[file]}});
  expect((await screen.findByRole("alert")).textContent).toContain(reason);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button",{name:"Import synthetic JSON"})));
  expect(request).toHaveBeenCalledTimes(2);
});
