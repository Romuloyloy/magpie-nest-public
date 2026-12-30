import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Models } from "../src/Models";
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});
const profile = { id: "4b", label: "Small", tag: "example", digest: "abc" };
function inventory(status: string) {
	return Promise.resolve({
		ok: true,
		json: async () => ({ profiles: [{ ...profile, status }], job: null }),
	});
}
it("only downloads on request and confirms the exact installation before removal", async () => {
	const fetch = vi
		.fn()
		.mockImplementationOnce(() => inventory("missing"))
		.mockImplementation(() => inventory("installed"));
	vi.stubGlobal("fetch", fetch);
	render(<Models />);
	const download = await screen.findByRole("button", {
		name: "Download Small",
	});
	expect(fetch).toHaveBeenCalledTimes(1);
	fireEvent.click(download);
	const remove = await screen.findByRole("button", { name: "Remove Small" });
	expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
		id: "4b",
		action: "download",
	});
	vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
	fireEvent.click(remove);
	expect(fetch).toHaveBeenCalledTimes(3);
	fireEvent.click(remove);
	await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
	expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual({
		id: "4b",
		action: "remove",
		confirm_digest: "abc",
	});
});
it.each(["unknown", "fake"])("disables mutations for %s", async (status) => {
	vi.stubGlobal("fetch", () => inventory(status));
	render(<Models />);
	await screen.findByText("Small");
	expect(screen.queryByRole("button")).toBeNull();
});
