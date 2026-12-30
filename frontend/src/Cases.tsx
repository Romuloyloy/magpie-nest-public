import { useEffect, useRef, useState } from "react";
import { Plus, Upload, Trash2 } from "lucide-react";
import { api, type Catalog } from "./api";
import { CaseDetail } from "./Library";
import { CategoryEditor, portable, failure, Contents } from "./CategoryEditor";
import "./cases.css";

import type { CategoryFile } from "./CategoryEditor";
type Suite = Catalog["case_suites"][number];

const prompt = `Create one original synthetic benchmark category for the topic below. Return only a UTF-8 JSON object (no Markdown, comments or extra keys), at most 49152 bytes. Follow this shape:
{"version":"magpie-cases-v1","name":"Word length","instruction":"Count the letters. Return the decimal count without units.","cases":[{"id":"short","title":"Short word","input":"fern","expected":"4"}]}

Use a unique name up to 80 characters without surrounding whitespace. Write one shared instruction up to 500 characters. Include 1 to 50 distinct cases with edge cases. For each, provide a unique id matching ^[a-z][a-z0-9-]{0,39}$, title up to 100 characters, input up to 1500 characters, and expected as a string up to 120 UTF-8 bytes. Each instruction plus input must fit 2000 UTF-8 bytes. Each string must contain a letter, number, punctuation mark or symbol. Avoid control or formatting characters in names. Names must be unique after Unicode normalization (NFKC), case folding and whitespace collapsing. No duplicate keys, NUL, unpaired surrogates, personal information or external resources.

Only instruction and input reach the model as task data. The app supplies the JSON answer wrapper. Specify a single unambiguous answer format. Check each expected string independently, including capitalization, punctuation and spaces. Do not reveal the solution in the instruction or input.
Topic and desired difficulty: `;

function ImportForm({
	done,
	lock,
}: {
	done: (message: string) => void;
	lock: (busy: boolean) => void;
}) {
	const [filename, setFilename] = useState("");
	const [copy, setCopy] = useState("");
	const [preview, setPreview] = useState<{ file: File; data: CategoryFile }>();
	const [busy, setBusy] = useState("");
	const [error, setError] = useState("");
	const sequence = useRef(0);
	const instructions = useRef<HTMLTextAreaElement>(null);

	async function validate(file?: File) {
		const request = ++sequence.current;
		setFilename(file?.name ?? "");
		setPreview(undefined);
		setError("");
		setBusy("");
		if (!file) return;
		if (!/\.json$/i.test(file.name) || file.size > 49152) {
			setError("Choose a .json file up to 48 KiB.");
			return;
		}
		setBusy("Checking file...");
		try {
			const data = await api<CategoryFile>(
				"/categories/validate",
				"POST",
				file,
			);
			if (request === sequence.current) setPreview({ file, data });
		} catch (e) {
			if (request === sequence.current) setError(failure(e));
		} finally {
			if (request === sequence.current) setBusy("");
		}
	}

	async function save() {
		if (!preview || busy) return;
		lock(true);
		setBusy("Importing...");
		setError("");
		try {
			const saved = await api<CategoryFile>(
				"/categories",
				"POST",
				preview.file,
			);
			done(`Imported ${saved.name}. Select it in Workbench.`);
		} catch (e) {
			setError(failure(e));
			setBusy("");
		} finally {
			lock(false);
		}
	}
	const saving = !!preview && !!busy;
	return (
		<section className="panel stack" id="import-category">
			<h2>1. Create a category</h2>
			<p>
				Copy these instructions into your preferred LLM and add your topic at
				the end. Or edit the example directly. Use synthetic data only. Never
				share personal information.
			</p>
			<textarea
				ref={instructions}
				aria-label="Category generation instructions"
				rows={7}
				value={prompt}
				readOnly
			/>
			<div className="between">
				<button
					type="button"
					className="secondary"
					onClick={async () => {
						try {
							await navigator.clipboard.writeText(prompt);
							setCopy("Instructions copied.");
						} catch {
							instructions.current?.select();
							setCopy("Copy the selected instructions manually.");
						}
					}}
				>
					Copy instructions
				</button>
				<a href="/category-example.json" download>
					Download example JSON
				</a>
				<a href="/category.schema.json" download>
					Download JSON Schema
				</a>
			</div>
			{copy && <small role="status">{copy}</small>}
			<h2>2. Validate your file</h2>
			<p>
				Save just the JSON as a UTF-8 .json file up to 48 KiB. Choose it to
				check the format locally. Nothing is saved until you confirm.
			</p>
			<label>
				Category file
				<input
					type="file"
					accept=".json"
					disabled={saving}
					onChange={(e) => void validate(e.target.files?.[0])}
				/>
			</label>
			{filename && (
				<small>
					Selected file: <bdi>{filename}</bdi>
				</small>
			)}
			<div role="status">
				{busy || (preview && "File validated. Review your cases below.")}
			</div>
			{preview && (
				<>
					<h2>3. Review before importing</h2>
					<p>
						Open each case to verify the answer yourself. Grading checks exact
						text, including spaces and capitalization. Only the instruction and
						input are shared as task data.
					</p>
					<Contents data={preview.data} />
					<button type="button" disabled={saving} onClick={save}>
						Confirm import
					</button>
				</>
			)}
			{error && (
				<p role="alert" className="notice fault">
					{error}
				</p>
			)}
		</section>
	);
}

function Saved({
	id,
	extend,
	disabled,
}: {
	id: string;
	extend: (file: CategoryFile) => void;
	disabled: boolean;
}) {
	const [data, setData] = useState<CategoryFile>();
	const [error, setError] = useState("");
	useEffect(() => {
		let stale = false;
		api<CategoryFile>(`/categories/${encodeURIComponent(id)}`)
			.then((file) => {
				if (!stale) setData(file);
			})
			.catch((e) => {
				if (!stale) setError(failure(e));
			});
		return () => {
			stale = true;
		};
	}, [id]);
	if (error) return <p role="alert">{error} Close and reopen to retry.</p>;
	return data ? (
		<>
			<Contents data={data} />
			<div className="between">
				<button
					type="button"
					className="secondary"
					onClick={() => {
						const url = URL.createObjectURL(
							new Blob([JSON.stringify(portable(data))], {
								type: "application/json",
							}),
						);
						const link = document.createElement("a");
						link.href = url;
						link.download = "magpie-category.json";
						link.click();
						setTimeout(() => URL.revokeObjectURL(url), 1000);
					}}
				>
					Export JSON
				</button>
				{data.cases.length < 50 ? (
					<button
						type="button"
						disabled={disabled}
						onClick={() => extend(portable(data))}
					>
						Create a copy with more cases
					</button>
				) : (
					<small>Full category (50 cases)</small>
				)}
			</div>
		</>
	) : (
		<p role="status">Loading category...</p>
	);
}

function Core({ suite, catalog }: { suite: Suite; catalog: Catalog }) {
	const [selected, select] = useState("");
	return (
		<details>
			<summary>
				{suite.label} ({suite.cases.length})
			</summary>
			{suite.cases.map((c) => {
				const title =
					c.title ??
					catalog.templates?.find(
						(t) => t.scenario === c.scenario && t.variant === c.seed % 5,
					)?.ticket;
				return (
					<details
						key={c.id}
						onToggle={(e) => {
							if (e.currentTarget.open) select(c.id);
						}}
						name={`core-${suite.id}`}
					>
						<summary>
							{title} / {c.id}
						</summary>
						{selected === c.id && (
							<CaseDetail
								suite={suite.id}
								path={
									"/library/" +
									encodeURIComponent(suite.id) +
									"/" +
									encodeURIComponent(c.id)
								}
							/>
						)}
					</details>
				);
			})}
		</details>
	);
}

export function Cases({
	catalog,
	refresh,
	onEditing,
}: {
	catalog: Catalog;
	refresh: () => void;
	onEditing?: (editing: boolean) => void;
}) {
	const core = catalog.case_suites.filter((s) => !s.imported);
	const imports = catalog.case_suites.filter((s) => s.imported);
	const [editor, setEditor] = useState<{ source?: CategoryFile }>();
	function start(source?: CategoryFile) {
		setEditor({ source });
		onEditing?.(true);
		announce("");
		warn("");
	}
	function close() {
		setEditor(undefined);
		onEditing?.(false);
		heading.current?.focus();
	}
	const [saving, lock] = useState(false);
	const [adding, setAdding] = useState(false);
	const [open, setOpen] = useState("");
	const [chosen, choose] = useState<Suite>();
	const [deleting, setDeleting] = useState(false);
	const [notice, announce] = useState("");
	const [error, warn] = useState("");
	const dialog = useRef<HTMLDialogElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => {
		if (chosen) dialog.current?.showModal();
	}, [chosen]);

	function done(message: string) {
		setAdding(false);
		close();
		warn("");
		announce(message);
		refresh();
	}

	async function remove() {
		if (!chosen?.imported || deleting) return;
		setDeleting(true);
		dialog.current?.close();
		try {
			await api(`/categories/${encodeURIComponent(chosen.id)}`, "DELETE", {});
			done(`Deleted ${chosen.label}. Saved runs are unchanged.`);
		} catch (e) {
			warn(failure(e));
		} finally {
			setDeleting(false);
		}
	}

	return (
		<div className="case-manager stack nest-library">
			<section className="panel stack">
				<div className="between">
					<h2 ref={heading} tabIndex={-1}>
						My categories ({imports.length}/32)
					</h2>
					<div className="between">
						<button
							type="button"
							disabled={deleting || adding || !!editor}
							onClick={() => start()}
						>
							<Plus aria-hidden />
							Create category
						</button>
						<button
							type="button"
							className="secondary"
							aria-expanded={adding}
							disabled={deleting || saving || !!editor}
							onClick={() => {
								setAdding(!adding);
								announce("");
								warn("");
							}}
						>
							<Upload aria-hidden />
							{adding ? "Close import" : "Import category"}
						</button>
					</div>
				</div>
				<p>
					Saved locally. Choose a category in <a href="#workbench">Workbench</a>{" "}
					to compare models.
				</p>
				{notice && <p role="status">{notice}</p>}
				{error && (
					<p role="alert" className="notice fault">
						{error}
					</p>
				)}
				{adding && <ImportForm done={done} lock={lock} />}
				{editor && (
					<CategoryEditor source={editor.source} close={close} done={done} />
				)}
				{!adding && !editor && !imports.length && (
					<p>
						No imported categories yet. Create a category here or open Import
						category for a JSON example and instructions.
					</p>
				)}
				{imports.map((s) => (
					<div key={s.id} className="stack">
						<div className="between">
							<button
								type="button"
								className="secondary"
								aria-expanded={open === s.id}
								onClick={() => setOpen(open === s.id ? "" : s.id)}
							>
								{s.label} ({s.cases.length})
							</button>
							<button
								type="button"
								className="secondary"
								disabled={deleting || adding || !!editor}
								aria-label={`Delete ${s.label}`}
								onClick={() => {
									choose(s);
									warn("");
									announce("");
								}}
							>
								<Trash2 aria-hidden /> Delete
							</button>
						</div>
						{open === s.id && (
							<Saved
								id={s.id}
								extend={start}
								disabled={deleting || adding || !!editor}
							/>
						)}
					</div>
				))}
			</section>
			<section className="panel stack">
				<h2>Core Set</h2>
				<p>
					{core.length} read-only categories /{" "}
					{core.reduce((n, s) => n + s.cases.length, 0)} cases. Built-in
					categories cannot be deleted.
				</p>
				{core.map((s) => (
					<Core key={s.id} catalog={catalog} suite={s} />
				))}
			</section>
			<dialog
				ref={dialog}
				className="remove-model"
				aria-labelledby="delete-category"
				aria-describedby="delete-effect"
				onClose={() => choose(undefined)}
			>
				<h2 id="delete-category">Delete {chosen?.label}?</h2>
				<p id="delete-effect">
					Remove this category and all its cases from Workbench. Saved results
					remain readable, but their setup cannot be copied. This cannot be
					undone.
				</p>
				<div className="between">
					<button
						type="button"
						className="secondary"
						onClick={() => dialog.current?.close()}
					>
						Keep category
					</button>
					<button type="button" onClick={remove}>
						Delete category
					</button>
				</div>
			</dialog>
		</div>
	);
}
