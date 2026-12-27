import { useState } from "react";
import type { Report } from "./api";
import { api } from "./api";
import type { Gold } from "./experiment";

export function Manage({
	displayName,
	kind,
	id,
	title,
	count,
	refresh,
	disabled = false,
}: {
	displayName?: string;
	kind: "incidents" | "runs";
	id: string;
	title: string;
	count: number;
	refresh: (deleted: boolean) => Promise<void>;
	disabled?: boolean;
}) {
	const [editing, setEditing] = useState(false);
	const [value, setValue] = useState(title);
	const name = title || displayName;
	const invalid = /[^A-Za-z0-9 -]/.test(value);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	async function save(remove: boolean) {
		const effect =
			kind === "runs"
				? "trials and their reports"
				: "reports and their review marks";
		if (
			remove &&
			!window.confirm(
				`Permanently delete ${name ? `${name} (${id})` : id} and ${count} ${effect}? This cannot be undone.`,
			)
		)
			return;
		setBusy(true);
		setError("");
		try {
			await api(
				`/${kind}/${encodeURIComponent(id)}`,
				remove ? "DELETE" : "PATCH",
				remove ? { confirm: id, count } : { title: value.trim() },
			);
			await refresh(remove);
			setEditing(false);
		} catch {
			setError(
				"Could not confirm the change. Refresh to check the saved record before retrying.",
			);
		} finally {
			setBusy(false);
		}
	}
	const removeButton = (
		<button
			type="button"
			className="danger"
			disabled={disabled || busy}
			onClick={() => save(true)}
		>
			{kind === "runs" ? "Delete run." : "Delete"}
		</button>
	);
	const renameForm = (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				void save(false);
			}}
		>
			<label>
				Fictional title only — letters, digits, spaces and hyphens
				<input
					required
					maxLength={60}
					aria-invalid={invalid}
					aria-describedby={invalid ? `title-error-${id}` : undefined}
					pattern="[A-Za-z0-9 \-]+"
					value={value}
					onChange={(e) => setValue(e.target.value)}
				/>
			</label>
			{invalid && (
				<small id={`title-error-${id}`} role="alert">
					Use A-Z, a-z, digits, spaces and hyphens only.
				</small>
			)}
			<button
				className="secondary"
				disabled={
					disabled || busy || invalid || !value.trim() || value.trim() === title
				}
				type="submit"
			>
				Save title
			</button>
			{kind === "runs" && removeButton}
		</form>
	);
	const feedback = error && <p role="alert">{error}</p>;
	if (kind === "incidents") {
		return (
			<section
				className="manage incident-actions"
				aria-label={`Selected incident ${id}`}
			>
				<small>Selected incident</small>
				<strong>{title || id}</strong>
				{title && <small>{id}</small>}
				<div className="incident-buttons">
					<button
						type="button"
						className="secondary"
						aria-expanded={editing}
						disabled={disabled || busy}
						onClick={() => {
							setValue(title);
							setEditing(!editing);
						}}
					>
						{editing ? "Cancel rename" : "Rename"}
					</button>
					{removeButton}
				</div>
				{editing && renameForm}
				{feedback}
			</section>
		);
	}
	return (
		<details className="panel inspect manage">
			<summary>Rename or delete run</summary>
			{renameForm}
			<small>Renaming preserves the evidence and results.</small>
			{feedback}
		</details>
	);
}

export function Expected({ gold }: { gold: Gold }) {
	return (
		<div className="reference">
			<h3>Expected · {gold.abstain ? "abstain" : "answer"}</h3>
			<p>
				{gold.service} · {gold.severity}
				{gold.cause && <> · {gold.cause}</>}
			</p>
			{gold.check && (
				<p>
					Check {gold.check} ({gold.chunk_id})
				</p>
			)}
			<small>Prewritten reference, withheld from search and inference.</small>
		</div>
	);
}

export function OriginalExpected({
	id,
	report,
}: {
	id: string;
	report?: Report;
}) {
	const [gold, setGold] = useState<Gold>();
	const [error, setError] = useState(false);
	return (
		<details
			className="panel inspect"
			onToggle={(e) => {
				if (e.currentTarget.open && !gold)
					api<Gold>(`/expected/${encodeURIComponent(id)}`)
						.then(setGold)
						.catch(() => setError(true));
			}}
		>
			<summary>Compare with the expected answer</summary>
			{gold ? (
				<>
					<Expected gold={gold} />
					{report && (
						<p>
							Saved report · {report.status} · {report.affected_service} ·{" "}
							{report.severity}.{" "}
							{report.severity === gold.severity &&
							report.affected_service === gold.service &&
							(report.status === "abstained") === gold.abstain
								? "Classification and response choice match."
								: "Classification or response choice differs."}{" "}
							Review the diagnosis and check yourself. A review mark records
							inspection only.
						</p>
					)}
				</>
			) : error ? (
				"Reference unavailable."
			) : (
				"Loading reference…"
			)}
		</details>
	);
}
