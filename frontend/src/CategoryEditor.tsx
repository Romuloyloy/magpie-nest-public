import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
export type CategoryFile = {
	version: string;
	name: string;
	instruction: string;
	cases: { id: string; title: string; input: string; expected: string }[];
};
export function failure(e: unknown) {
	return e instanceof ApiError
		? e.message
		: "Request interrupted. Refresh to check saved categories before retrying.";
}

export function Contents({ data }: { data: CategoryFile }) {
	return (
		<div className="stack">
			<strong>
				{data.name} / {data.cases.length}{" "}
				{data.cases.length === 1 ? "case" : "cases"}
			</strong>
			<small>{data.version} / exact-text-v1</small>
			<div>
				Shared instruction<pre>{data.instruction}</pre>
			</div>
			{data.cases.map((c) => (
				<details key={c.id}>
					<summary>
						{c.title} / {c.id}
					</summary>
					Input<pre>{c.input}</pre>
					Expected answer<pre>{JSON.stringify(c.expected)}</pre>
				</details>
			))}
		</div>
	);
}

type Item = CategoryFile["cases"][number];

export function portable({
	version,
	name,
	instruction,
	cases,
}: CategoryFile): CategoryFile {
	return { version, name, instruction, cases };
}

const bytes = (value: string) => new TextEncoder().encode(value).length;
const normalize = (name: string) =>
	name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();

function blank(index: number, existing: Item[]) {
	while (existing.some((c) => c.id === `case-${index}`)) index++;
	return { id: `case-${index}`, title: "", input: "", expected: "" };
}

export function CategoryEditor({
	source,
	close,
	done,
}: {
	source?: CategoryFile;
	close: () => void;
	done: (message: string) => void;
}) {
	const originals = source?.cases ?? [];
	const [draft, setDraft] = useState<CategoryFile>(() => ({
		version: "magpie-cases-v1",
		name: "",
		instruction: source?.instruction ?? "",
		cases: [...originals, blank(1, originals)],
	}));
	const [validated, setValidated] = useState(false);
	const [busy, setBusy] = useState("");
	const [error, setError] = useState("");
	const [field, setField] = useState("");
	const sequence = useRef(0);
	const next = useRef(2);
	const discard = useRef<HTMLDialogElement>(null);
	const nameRef = useRef<HTMLInputElement>(null);
	const preview = useRef<HTMLHeadingElement>(null);
	const size = bytes(JSON.stringify(draft));
	const count = draft.cases.length;
	const saving = busy === "Saving...";
	const titles = draft.cases.map((c) => normalize(c.title));

	useEffect(() => {
		nameRef.current?.focus();
		function guard(event: BeforeUnloadEvent) {
			event.preventDefault();
			event.returnValue = true;
		}
		window.addEventListener("beforeunload", guard);
		return () => window.removeEventListener("beforeunload", guard);
	}, []);
	useEffect(() => {
		if (validated) preview.current?.focus();
	}, [validated]);

	function change(data: CategoryFile) {
		sequence.current++;
		setBusy("");
		setValidated(false);
		setError("");
		setField("");
		setDraft(data);
	}

	function issue(message: string) {
		const match = /cases\[(\d+)\]\.(title|input|expected)/.exec(message);
		const key = match
			? `${draft.cases[Number(match[1])].id}-${match[2]}`
			: message.includes("category.name")
				? "name"
				: message.includes("category.instruction")
					? "instruction"
					: "";
		setField(key);
		setError(
			match
				? message.replace(match[0], `Case ${Number(match[1]) + 1} ${match[2]}`)
				: message
						.replace("category.name", "category name")
						.replace("category.instruction", "shared instruction"),
		);
		requestAnimationFrame(() =>
			document.getElementById(`editor-${key || "error"}`)?.focus(),
		);
	}

	async function submit(save: boolean) {
		if (busy || (save && !validated)) return;
		if (size > 49152)
			return issue(
				"Shorten this category to 48 KiB or split it into smaller categories.",
			);
		if (source && normalize(draft.name) === normalize(source.name))
			return issue("Choose a different category.name for this copy.");
		const request = ++sequence.current;
		setField("");
		setBusy(save ? "Saving..." : "Checking...");
		setError("");
		try {
			await api(save ? "/categories" : "/categories/validate", "POST", draft);
			if (sequence.current !== request) return;
			if (save) done(`Saved ${draft.name}. Select it in Workbench.`);
			else setValidated(true);
		} catch (e) {
			if (sequence.current === request) {
				setValidated(false);
				issue(failure(e));
			}
		} finally {
			if (sequence.current === request) setBusy("");
		}
	}

	function problem(key: string) {
		return (
			error &&
			field === key && (
				<p
					id="editor-error"
					role="alert"
					className="notice fault"
					tabIndex={-1}
				>
					{error}
				</p>
			)
		);
	}

	function described(key: string) {
		return {
			"aria-invalid": field === key,
			"aria-describedby": field === key ? "editor-error" : undefined,
		};
	}

	return (
		<section className="panel stack category-editor">
			<div className="between">
				<h2>{source ? "Extend a copy" : "Create an exact-text category"}</h2>
				<button
					type="button"
					className="secondary"
					disabled={saving}
					onClick={() => discard.current?.showModal()}
				>
					Discard draft
				</button>
			</div>
			<p>
				Use synthetic examples only. Only the shared instruction and input go to
				the model as task data. You supply the expected text. Check it yourself
				before saving. Every space and capital letter counts.
			</p>
			{source ? (
				<details>
					<summary>
						Copying {source.name} ({originals.length} read-only)
					</summary>
					<p>
						The original and its saved runs stay unchanged. The copy gets its
						own identity and keeps the original instruction and case IDs.
					</p>
					<Contents data={source} />
				</details>
			) : (
				<p className="editor-example">
					Example instruction: Count the letters. Reply with digits only.
					<br />
					Input: fern &nbsp; Expected text: 4
				</p>
			)}
			<label htmlFor="editor-name">
				Category name{source ? " (choose a new name)" : ""}
			</label>
			<input
				ref={nameRef}
				id="editor-name"
				disabled={saving}
				{...described("name")}
				value={draft.name}
				onChange={(e) => change({ ...draft, name: e.target.value })}
				placeholder="e.g. Word length"
			/>
			{problem("name")}
			<label>
				Shared instruction{source ? " (read-only)" : ""}
				<textarea
					rows={3}
					id="editor-instruction"
					disabled={saving}
					readOnly={!!source}
					{...described("instruction")}
					value={draft.instruction}
					onChange={(e) => change({ ...draft, instruction: e.target.value })}
				/>
			</label>
			{problem("instruction")}
			<small>
				Up to 80 characters for the name and 500 for the instruction. Include
				the answer format. The app handles JSON wrapping.
			</small>

			{draft.cases.slice(originals.length).map((c, i) => {
				const index = i + originals.length;
				function update(edit: Partial<Item>) {
					change({
						...draft,
						cases: draft.cases.map((item) =>
							item === c ? { ...item, ...edit } : item,
						),
					});
				}
				const total = bytes(draft.instruction + c.input);
				return (
					<fieldset key={c.id} disabled={saving} className="stack">
						<legend>
							Case {index + 1} / {c.id}
						</legend>
						<label>
							Case title
							<input
								id={`editor-${c.id}-title`}
								{...described(`${c.id}-title`)}
								value={c.title}
								onChange={(e) => update({ title: e.target.value })}
							/>
						</label>
						{problem(`${c.id}-title`)}
						{titles[index] && titles.indexOf(titles[index]) !== index && (
							<small>
								Duplicate title. A distinct title makes cases easier to select.
							</small>
						)}
						<label>
							Input
							<textarea
								rows={3}
								id={`editor-${c.id}-input`}
								{...described(`${c.id}-input`)}
								value={c.input}
								onChange={(e) => update({ input: e.target.value })}
							/>
						</label>
						{problem(`${c.id}-input`)}
						<small>
							Instruction + input: {total}/2000 bytes. Up to 1500 input
							characters.
						</small>
						<label>
							Expected exact text
							<textarea
								rows={2}
								id={`editor-${c.id}-expected`}
								{...described(`${c.id}-expected`)}
								value={c.expected}
								onChange={(e) => update({ expected: e.target.value })}
							/>
						</label>
						{problem(`${c.id}-expected`)}
						<div className="between">
							<small>{bytes(c.expected)}/120 UTF-8 bytes</small>
							{count > originals.length + 1 && (
								<button
									type="button"
									className="secondary"
									aria-label={`Remove case ${index + 1}`}
									onClick={() => {
										const remaining = draft.cases.filter((item) => item !== c);
										change({ ...draft, cases: remaining });
										const target = remaining[index] ?? remaining[index - 1];
										requestAnimationFrame(() =>
											document
												.getElementById(`editor-${target.id}-title`)
												?.focus(),
										);
									}}
								>
									Remove case
								</button>
							)}
						</div>
					</fieldset>
				);
			})}
			<div className="between">
				<button
					type="button"
					className="secondary"
					disabled={saving || count >= 50}
					onClick={() => {
						const item = blank(next.current, draft.cases);
						next.current = Number(item.id.slice(5)) + 1;
						change({ ...draft, cases: [...draft.cases, item] });
						requestAnimationFrame(() =>
							document.getElementById(`editor-${item.id}-title`)?.focus(),
						);
					}}
				>
					Add case
				</button>
				<small>
					{count}/50 cases / {size} of 49152 bytes
				</small>
				{!validated && (
					<button type="button" disabled={!!busy} onClick={() => submit(false)}>
						Validate and preview
					</button>
				)}
			</div>
			{problem("")}
			<div role="status">
				{busy ||
					(size > 49152 && "Over 48 KiB. Shorten the category before saving.")}
			</div>
			{validated && (
				<>
					<h2 ref={preview} tabIndex={-1}>
						Review before saving
					</h2>
					<p>
						Format checked. Open each case to verify your answer in quotes.
						Editing any field requires a new preview.
					</p>
					<Contents data={draft} />
					<button type="button" disabled={saving} onClick={() => submit(true)}>
						Save category
					</button>
				</>
			)}
			<dialog
				ref={discard}
				className="remove-model"
				aria-labelledby="discard-heading"
			>
				<h2 id="discard-heading">Discard this draft?</h2>
				<p>Unsaved changes will be lost.</p>
				<div className="between">
					<button
						type="button"
						className="secondary"
						onClick={() => discard.current?.close()}
					>
						Keep editing
					</button>
					<button
						type="button"
						onClick={() => {
							discard.current?.close();
							close();
						}}
					>
						Discard changes
					</button>
				</div>
			</dialog>
		</section>
	);
}
