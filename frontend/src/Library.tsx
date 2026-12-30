import { BookOpen, Cpu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, type Catalog } from "./api";
import type { Gold, Preview } from "./experiment";
import "./library.css";

type Reference = Partial<Preview> & {
	expected: Gold | Record<string, unknown>;
	input?: string;
};
const availability = {
	changed: "Digest changed",
	installed: "Installed locally",
	missing: "Not installed",
	unknown: "Availability unknown",
	fake: "Simulated provider",
};

function Models({ models }: { models: Catalog["models"] }) {
	return (
		<>
			<p>
				Workbench offers all ten categories for each profile. Installation does
				not verify inference. Runtime notes apply only to a matching artifact.
				Only IT triage offers runbooks. Browsing never loads or downloads a
				model.
			</p>
			<div className="lib-models">
				{models.map((m) => (
					<article key={m.id}>
						<div className="lib-meta">
							<strong>{availability[m.status]}</strong>
						</div>
						<h2>{m.label}</h2>
						<code>{m.tag}</code>
						<dl>
							<dt>Family</dt>
							<dd>{m.family}</dd>
							<dt>Parameters</dt>
							<dd>{m.size}</dd>
							<dt>Quantization</dt>
							<dd>{m.quantization}</dd>
							{!m.registered && m.download && (
								<>
									<dt>Download</dt>
									<dd>About {m.download}</dd>
								</>
							)}
							<dt>Thinking</dt>
							<dd>
								{m.think === "low"
									? "Low (required reasoning)"
									: "Off requested"}
							</dd>
							<dt>License</dt>
							<dd>{m.license}</dd>
							<dt>Source</dt>
							<dd>{m.registered ? "Local registration" : m.source}</dd>
						</dl>
						{m.placement && <p>{m.placement}</p>}
						<p>
							{m.status === "fake"
								? "Local inventory unchecked in simulation."
								: m.runtime}
						</p>
					</article>
				))}
			</div>
		</>
	);
}

export function CaseDetail({ path, suite }: { path: string; suite: string }) {
	const [data, setData] = useState<Reference | null>(null);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		if (failed) return;
		let current = true;
		api<Reference>(path)
			.then((result) => {
				if (current) setData(result);
			})
			.catch(() => {
				if (current) setFailed(true);
			});
		return () => {
			current = false;
		};
	}, [path, failed]);
	if (failed)
		return (
			<p role="alert">
				Case details unavailable.{" "}
				<button
					type="button"
					onClick={() => {
						setFailed(false);
					}}
				>
					Try again
				</button>
			</p>
		);
	if (!data) return <p role="status">Loading case…</p>;
	const { incident, library, input, expected } = data;
	const gold = expected as Gold;
	const answers = incident
		? {
				service: gold.service,
				severity: gold.severity,
				decision: gold.abstain ? "Abstain" : "Answer",
				cause: gold.cause,
				check: gold.check,
				section: gold.chunk_id,
			}
		: expected;
	return (
		<>
			<h3>Case input</h3>
			{incident ? (
				<dl>
					{incident.observations.map((o) => (
						<div key={o.id}>
							<dt>{o.kind}</dt>
							<dd>
								{o.text}{" "}
								{o.kind === "metric" && (
									<strong>
										{o.name} {o.value} {o.unit}
									</strong>
								)}
								<small>
									{o.id} · {o.service} · {o.at}
								</small>
							</dd>
						</div>
					))}
				</dl>
			) : (
				<p className="lib-text">{input}</p>
			)}
			{library && (
				<details>
					<summary>Runbook library ({library.length} sections)</summary>
					<p>
						These guides are available for retrieval. Inspect a saved trial in
						Workbench to see which sections were sent.
					</p>
					{library.map((b) => (
						<section key={b.id}>
							<strong>{b.heading}</strong>
							<small>
								{b.service} · {b.id} · {b.revision}
							</small>
							<p className="lib-text">{b.text}</p>
						</section>
					))}
				</details>
			)}
			<section className="lib-reference">
				<h3>Expected answer</h3>
				<p>For scoring and review only. Hidden from the model.</p>
				<dl>
					{Object.entries(answers).map(([k, v]) => (
						<div key={k}>
							<dt>{k}</dt>
							<dd>{v === "" ? "—" : String(v)}</dd>
						</div>
					))}
				</dl>
				<strong>How to pass</strong>
				<p>
					{incident
						? "Match the service, severity and decision to answer or abstain. Review the diagnosis, suggested check and citation support manually."
						: suite === "grounded"
							? "Match whole words including units, counted nouns and essential modifiers and the supporting document ID. If neither document answers the question, both fields must be null."
							: suite !== "extraction"
								? "Return one JSON field named answer with the exact string shown. Case and punctuation matter."
								: "Match all three fields exactly. Missing information is null. Explicitly non-urgent means false."}
				</p>
			</section>
		</>
	);
}

export function Library({ catalog }: { catalog: Catalog }) {
	const [models, showModels] = useState(false);
	const [category, setCategory] = useState("");
	const [query, setQuery] = useState("");
	const [selected, select] = useState("");
	const searchField = useRef<HTMLInputElement>(null);
	const selectedButton = useRef<HTMLButtonElement>(null);
	const detailHeading = useRef<HTMLHeadingElement>(null);
	const core = catalog.case_suites.filter((s) => !s.imported);
	const entries = core.flatMap((s) =>
		s.cases.map((c) => {
			const t = catalog.templates?.find(
				(t) => t.scenario === c.scenario && t.variant === c.seed % 5,
			);
			const title = c.title ?? t?.ticket ?? c.id;
			return {
				s,
				c,
				title,
				path:
					"/library/" +
					encodeURIComponent(s.id) +
					"/" +
					encodeURIComponent(c.id),
				text: [
					s.label,
					c.id,
					c.scenario,
					title,
					c.input,
					t?.log,
					t?.event,
					t?.metric,
				]
					.join(" ")
					.toLowerCase(),
			};
		}),
	);
	const matches = entries.filter(
		(r) =>
			(!category || r.s.id === category) &&
			r.text.includes(query.trim().toLowerCase()),
	);
	const active = matches.find((r) => r.path === selected) ?? matches[0];
	return (
		<div className="nest-library">
			<div className="lib-switch">
				<button
					type="button"
					aria-pressed={!models}
					onClick={() => showModels(false)}
				>
					<BookOpen aria-hidden />
					Cases ({entries.length})
				</button>
				<button
					type="button"
					aria-pressed={models}
					onClick={() => showModels(true)}
				>
					<Cpu aria-hidden />
					Models ({catalog.models.length})
				</button>
			</div>
			{models ? (
				<Models models={catalog.models} />
			) : (
				<>
					<p>
						Browse predefined cases here. In Workbench, choose Structured data
						extraction or Grounded document Q&amp;A to create a custom case.
						Saved runs are in Workbench.
					</p>
					<div className="lib-tools">
						<label>
							Category
							<select
								value={category}
								onChange={(e) => {
									setCategory(e.target.value);
									select("");
								}}
							>
								<option value="">All categories</option>
								{core.map((s) => (
									<option key={s.id} value={s.id}>
										{s.label} ({s.cases.length})
									</option>
								))}
							</select>
						</label>
						<label>
							Search cases
							<input
								type="search"
								ref={searchField}
								placeholder="Title, service or case ID"
								value={query}
								onChange={(e) => {
									setQuery(e.target.value);
									select("");
								}}
							/>
						</label>
					</div>
					<div className="lib-layout">
						<div>
							<p role="status">
								{matches.length} of {entries.length} cases
							</p>
							{active ? (
								<div className="lib-list" key={`${category}:${query}`}>
									{matches.map((r) => (
										<button
											key={r.path}
											type="button"
											aria-pressed={active.path === r.path}
											ref={active.path === r.path ? selectedButton : undefined}
											onClick={() => {
												select(r.path);
												detailHeading.current?.focus();
											}}
										>
											<small>{r.c.id}</small>
											{r.title}
										</button>
									))}
								</div>
							) : (
								<button
									type="button"
									onClick={() => {
										setQuery("");
										setCategory("");
										searchField.current?.focus();
									}}
								>
									Clear filters
								</button>
							)}
						</div>
						{active && (
							<article>
								<div className="lib-meta">
									<strong>{active.s.label}</strong>
									<span>{active.c.id}</span>
									{active.s.id === "it-triage" && (
										<span>
											Seed {active.c.seed} · {active.c.split}
										</span>
									)}
								</div>
								<h2 ref={detailHeading} tabIndex={-1} aria-live="polite">
									{active.title}
								</h2>
								<button
									type="button"
									className="secondary"
									onClick={() => selectedButton.current?.focus()}
								>
									Back to case list
								</button>
								<CaseDetail
									key={active.path}
									path={active.path}
									suite={active.s.id}
								/>
							</article>
						)}
					</div>
				</>
			)}
		</div>
	);
}
