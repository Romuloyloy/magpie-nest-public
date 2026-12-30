import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Library } from "../src/Library";
import type { Catalog } from "../src/api";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});
const catalog: Catalog = {
	model: "test",
	scenarios: [],
	max_trials: 12,
	default_model: "test",
	models: [
		{
			id: "test",
			family: "Test",
			label: "Test 4B",
			size: "4B",
			tag: "test:4b",
			quantization: "Q4",
			source: "Fixture",
			license: "Example",
			experimental: true,
			status: "unknown",
			digest: null,
			runtime: "Untested",
			download: "14 GB",
			placement: "Substantial CPU offload.",
			think: "low",
		},
	],
	case_suites: [
		{
			id: "it-triage",
			label: "Triage",
			cases: [{ id: "shop-0", scenario: "shop", seed: 0, split: "dev" }],
		},
		{
			id: "grounded",
			label: "Questions",
			cases: [
				{ id: "missing", title: "Absent answer", scenario: "missing", seed: 1 },
			],
		},
	],
};
it("filters by category and query, isolates reference answers and displays runbook text", async () => {
	const fetcher = vi.fn(async (path: string) =>
		Response.json(
			path.includes("grounded")
				? { input: "Question?", expected: { answer: null, citation: null } }
				: {
						incident: { observations: [] },
						library: [{ id: "a", text: "Inspect the queue" }],
						expected: { service: "shop", severity: "high", abstain: false },
					},
		),
	);
	vi.stubGlobal("fetch", fetcher);
	render(<Library catalog={catalog} />);
	fireEvent.click(await screen.findByText(/Runbook library/));
	expect(screen.getByText("Inspect the queue")).toBeTruthy();
	const pick = screen.getByRole("button", { name: /missing/ });
	fireEvent.click(pick);
	expect(document.activeElement).toBe(
		screen.getByRole("heading", { name: "Absent answer" }),
	);
	fireEvent.click(screen.getByRole("button", { name: "Back to case list" }));
	expect(document.activeElement).toBe(pick);
	fireEvent.change(screen.getByLabelText("Category"), {
		target: { value: "grounded" },
	});
	expect(await screen.findByText("Question?")).toBeTruthy();
	expect(screen.getAllByText("null")).toHaveLength(2);
	expect(screen.queryByText("Inspect the queue")).toBeNull();
	fireEvent.change(screen.getByLabelText("Search cases"), {
		target: { value: "SHOP" },
	});
	fireEvent.click(screen.getByText("Clear filters"));
	expect(document.activeElement).toBe(screen.getByLabelText("Search cases"));
	expect(await screen.findByText("high")).toBeTruthy();
});
it("distinguishes unknown availability and escapes case text without launching", async () => {
	const fetcher = vi.fn(async () =>
		Response.json({
			input: "<b>text</b>",
			expected: { answer: null, citation: null },
		}),
	);
	vi.stubGlobal("fetch", fetcher);
	render(
		<Library
			catalog={{ ...catalog, case_suites: catalog.case_suites.slice(1) }}
		/>,
	);
	expect(await screen.findByText("<b>text</b>")).toBeTruthy();
	fireEvent.click(screen.getByRole("button", { name: /Models/ }));
	expect(screen.queryByText(/experimental/i)).toBeNull();
	expect(screen.getByText("Availability unknown")).toBeTruthy();
	expect(screen.getByText("test:4b")).toBeTruthy();
	expect(screen.getByText("About 14 GB")).toBeTruthy();
	expect(screen.getByText(/Low .*required reasoning/)).toBeTruthy();
	expect(screen.getByText(/Substantial CPU offload/)).toBeTruthy();
	expect(fetcher).toHaveBeenCalledTimes(1);
	expect(fetcher).toHaveBeenCalledWith(
		"/api/v1/library/grounded/missing",
		expect.objectContaining({ method: "GET" }),
	);
});
