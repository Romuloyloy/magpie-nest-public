import { useState } from "react";
import type { Incident, Report, Template } from "./api";

export function Templates({ rows }: { rows: Template[] }) {
	const [query, setQuery] = useState("");
	const [service, setService] = useState("");
	const visible = rows.filter(
		(r) =>
			(!service || r.scenario === service) &&
			Object.values(r)
				.join(" ")
				.toLowerCase()
				.includes(query.trim().toLowerCase()),
	);
	return (
		<details className="panel inspect">
			<summary>Browse all {rows.length} incident templates</summary>
			<p>
				These are the source stories, not saved incidents. Each service has five
				variants. Divide the seed by five and use the remainder as the variant.
				Each seed adds that many seconds to the starting time. For
				non-percentage metrics starting at 10 or more, each group of five seeds
				adds one to the base value, cycling from +0 to +4.
			</p>
			<p>
				Expected evaluation labels are stored separately and never supplied to
				search or the model. Browsing creates nothing.
			</p>
			<div className="fields">
				<label>
					Search templates
					<input
						type="search"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
					/>
				</label>
				<label>
					Filter service
					<select value={service} onChange={(e) => setService(e.target.value)}>
						<option value="">All services</option>
						{[...new Set(rows.map((r) => r.scenario))].map((s) => (
							<option key={s}>{s}</option>
						))}
					</select>
				</label>
			</div>
			<p aria-live="polite">
				{visible.length} of {rows.length} templates
			</p>
			<div className="templateList">
				{visible.map((r) => (
					<details key={r.scenario + r.variant}>
						<summary>
							{r.scenario} · Variant {r.variant} · {r.ticket}
						</summary>
						<p>
							<strong>Example seeds</strong> {r.variant}, {r.variant + 5},{" "}
							{r.variant + 10}
						</p>
						<p>
							<strong>Event</strong> {r.event}
						</p>
						<p>
							<strong>Base metric</strong> {r.metric} · {r.value} {r.unit}
						</p>
						<p>
							<strong>Log</strong> {r.log}
						</p>
						<p>
							<strong>Ticket</strong> {r.ticket}
						</p>
					</details>
				))}
			</div>
		</details>
	);
}

export function Inspect({
	incident,
	report,
	diagnostic = false,
}: {
	incident: Incident;
	report?: Report;
	diagnostic?: boolean;
}) {
	const { inspection, ...saved } = report ?? {};
	const docs = report?.sources.filter((s) => s.kind === "runbook") ?? [];
	const called = inspection?.mode === "ollama";
	const seed = (Date.parse(incident.occurred_at) - Date.UTC(2025, 0, 1)) / 1000;
	return (
		<details className="panel inspect">
			<summary>Inspect evidence, model input and output</summary>
			<details>
				<summary>1 · Original incident</summary>
				<p>
					From the stored timeline · Seed {seed} · Variant {seed % 5}
				</p>
				<pre>{JSON.stringify(incident, null, 2)}</pre>
			</details>
			{report ? (
				<>
					<details>
						<summary>
							2 · {called ? "Runbook sections sent" : "Saved runbook sections"}{" "}
							({docs.length})
						</summary>
						<p>
							Includes uncited sections retained after the context limit.
							Earlier search candidates are not recorded.
						</p>
						{docs.map((d) => (
							<p key={d.id}>
								<strong>
									{d.reference} · Revision {d.revision}
								</strong>
								<br />
								{d.excerpt}
							</p>
						))}
					</details>
					<details>
						<summary>3 · Model input</summary>
						<p>Configured model · {report.model || "Unrecorded"}</p>
						{!inspection ? (
							<p>
								Historical report. The exact request and original model output
								were not recorded. Saved sources alone cannot confirm a model
								call.
							</p>
						) : called && inspection.payload ? (
							<>
								<p>Exact prompt sent to Ollama</p>
								<pre>{inspection.payload.prompt}</pre>
								<details>
									<summary>Full request JSON including model settings</summary>
									<pre>{JSON.stringify(inspection.payload, null, 2)}</pre>
								</details>
							</>
						) : (
							<p>
								{inspection.mode === "guard"
									? "Application guard stopped analysis before inference."
									: "Fake provider used local rules."}{" "}
								No model request was sent.
							</p>
						)}
					</details>
					<details>
						<summary>4 · Model output</summary>
						{called ? (
							<>
								<p>
									Parsed model fields. For guided answers the app replaces the suggested check with a cited runbook instruction. Review all claims before acting.
								</p>
								<pre>{JSON.stringify(inspection?.output, null, 2)}</pre>
							</>
						) : (
							<p>
								{inspection
									? "No AI output for this report."
									: "Original output unavailable for this historical report."}
							</p>
						)}
					</details>
					<details>
						<summary>5 · {diagnostic ? "Diagnostic output and citations" : "Validated report and citations"}</summary>
						<p>
							Validation checks structure and references. Review the evidence to
							judge the diagnosis.
						</p>
						<pre>{JSON.stringify(saved, null, 2)}</pre>
					</details>
				</>
			) : (
				<p>No report was saved for this incident.</p>
			)}
		</details>
	);
}
