import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { Pipeline } from "../src/Pipeline";

it("explains each path and opens local setup without launching a run", () => {
  render(<Pipeline fake />);
  expect(screen.getByText(/Simulation active/)).toBeTruthy();
  expect(screen.queryByText(/local model are real/)).toBeNull();
  for (const name of ["IT incident triage", "Structured data extraction", "Grounded document Q&A"]) {
    expect(screen.getByRole("heading", { name })).toBeTruthy();
  }
  for (const label of ["Quantity reasoning","Calendar calculations","Dependency planning","Logical inference","Program tracing","Table analysis","Text transformations"]) {
    expect(screen.getByText(label)).toBeTruthy();
  }
  expect(screen.getAllByRole("listitem")).toHaveLength(6);
  expect(screen.getByText(/answer key stays outside/)).toBeTruthy();
  const setup = screen.getByText("Start the local stack");
  fireEvent.click(setup);
  expect(setup.closest("details")?.open).toBe(true);
  expect(screen.getByText(/python scripts\/stack.py cpu/)).toBeTruthy();
});
