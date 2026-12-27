import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Configure } from "../src/Setup";
import { customError } from "../src/CustomCase";
import { copySetup, request, type Setup, type Entry } from "../src/experiment";
import type { Catalog } from "../src/api";

afterEach(cleanup);
const catalog = {
	case_suites: ["grounded", "extraction", "logic"].map((id) => ({
		id,
		label: id,
		version: id + "-v1",
		cases: [{ id: "preset", scenario: id, seed: 0, title: "Preset" }],
	})),
	models: [{ id: "4b", label: "Small", status: "fake" }],
	max_trials: 12,
} as Catalog;

function Editor() {
	const [setup, set] = useState<Setup>({
		suite: "custom",
		suite_id: "grounded",
		scenario: "grounded",
		seed: 0,
		cases: [{ id: "preset", seed: 0 }],
		models: ["4b"],
		retrieval: [true],
		prompt_version: "grounded-v1",
	});
	return (
		<>
			<Configure
				catalog={catalog}
				setup={setup}
				set={set}
				start={() => {}}
				blocked={false}
				revision={0}
			/>
			<pre data-testid="wire">{JSON.stringify(request(setup))}</pre>
		</>
	);
}
function edit(label: string | RegExp, value: string) {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
const wire = () => JSON.parse(screen.getByTestId("wire").textContent ?? "");
const start = () =>
	screen.getByRole("button", { name: "Start run" }) as HTMLButtonElement;
it("keeps optional grading separate from abstention, validates citations and copies the packet", () => {
	render(<Editor />);
	fireEvent.click(screen.getByLabelText("Custom case"));
	expect(screen.queryByText("Randomize / reroll")).toBeNull();
	expect(start().disabled).toBe(true);
	edit("Document A", "  Kits are blue. ");
	edit("Document B", "Boxes are green.");
	edit("Question", "What color are the boxes?");
	expect(start().disabled).toBe(false);
	expect(wire().custom_input).toEqual({
		a: "Kits are blue.",
		b: "Boxes are green.",
		question: "What color are the boxes?",
	});
	edit(/Grading/, "abstain");
	expect(wire().custom_input.expected).toEqual({
		answer: null,
		citation: null,
	});
	edit(/Grading/, "answer");
	const field = screen.getByLabelText("Expected answer");
	const message = () =>
		document.getElementById(field.getAttribute("aria-describedby") ?? "")
			?.textContent;
	expect(message()).toMatch(/Copy an exact phrase/);
	expect(field.hasAttribute("aria-invalid")).toBe(false);
	fireEvent.blur(field);
	expect(message()).toMatch(/Expected answer error.*Enter an answer/);
	edit("Expected answer", "green.");
	expect(message()).toMatch(/Use only letters/);
	edit("Expected answer", "green");
	expect(field.getAttribute("aria-invalid")).toBe("true");
	expect(message()).toMatch(/Expected answer error.*document A/);
	expect(start().disabled).toBe(true);
	edit(/Citation/, "B");
	edit("Expected answer", "reen");
	expect(start().disabled).toBe(true);
	edit("Expected answer", "green");
	expect(field.hasAttribute("aria-invalid")).toBe(false);
	expect(message()).not.toMatch(/error/);
	expect(start().disabled).toBe(false);
	const saved = wire();
	const old = { ...saved, arms: ["4b-direct"] } as Entry;
	expect(copySetup(old, "grounded-v2").prompt_version).toBe("grounded-v2");
	expect(old.prompt_version).toBe("grounded-v1");
	expect(saved.cases).toEqual([{ id: "custom", seed: 0 }]);
	expect(saved.custom_input.expected).toEqual({
		answer: "green",
		citation: "B",
	});
	expect(
		request(copySetup({ ...saved, arms: ["4b-direct"] } as Entry)),
	).toEqual(saved);
	edit(/Benchmark category/, "extraction");
	expect(wire().custom_input).toBeUndefined();
	expect(screen.getByText("Randomize / reroll")).toBeTruthy();
});
it("separates missing extraction values from ungraded input", () => {
	render(<Editor />);
	edit(/Benchmark category/, "extraction");
	fireEvent.click(screen.getByLabelText("Custom case"));
	edit("Order note", "Send clips.");
	expect(wire().custom_input).toEqual({ note: "Send clips." });
	fireEvent.click(screen.getByLabelText("Grade against expected fields"));
	expect(wire().custom_input.expected).toEqual({
		item: "clips",
		quantity: null,
		urgent: null,
	});
	edit(/Expected urgency/, "false");
	edit(/Expected quantity/, "9");
	expect(wire().custom_input.expected).toEqual({
		item: "clips",
		quantity: 9,
		urgent: false,
	});
	expect(customError({ note: "中".repeat(801) })).toBeTruthy();
});

it("clears custom fields when switching to fixed reasoning cases", () => {
	render(<Editor />);
	fireEvent.click(screen.getByLabelText("Custom case"));
	edit(/Benchmark category/, "logic");
	expect(screen.queryByLabelText("Custom case")).toBeNull();
	expect(screen.getByText(/string must match exactly/)).toBeTruthy();
	expect(wire()).toMatchObject({
		suite_id: "logic",
		prompt_version: "logic-v1",
		cases: [{ id: "preset", seed: 0 }],
		models: ["4b"],
	});
	expect(wire()).not.toHaveProperty("custom_input");
	expect(wire()).not.toHaveProperty("retrieval");
});
