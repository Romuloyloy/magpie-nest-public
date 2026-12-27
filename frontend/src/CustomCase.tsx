import { useId, useState } from "react";
import {
	trimCustom,
	type CustomInput,
	type Documents,
	type Extraction,
} from "./experiment";

export function customPreview(input: CustomInput) {
	const data = trimCustom(input);
	return "note" in data
		? data.note
		: `[A] ${data.a}\n[B] ${data.b}\nQuestion: ${data.question}`;
}

export function customError(input: CustomInput) {
	return inputError(input) || answerError(input);
}

function inputError(input: CustomInput) {
	const data = trimCustom(input);
	const fields = "note" in data ? [data.note] : [data.a, data.b, data.question];
	if (fields.some((v) => !v || /\p{C}|\p{Zl}|\p{Zp}/u.test(v)))
		return "Fill each input with one line of printable text.";
	if (new TextEncoder().encode(customPreview(data)).length > 2400)
		return "Shorten the sample to 2,400 UTF-8 bytes or less.";
}

function answerError(input: CustomInput) {
	const data = trimCustom(input);
	if ("question" in data && data.expected?.citation) {
		const { answer, citation } = data.expected;
		if (!answer) return "Enter an answer or choose a different grading option.";
		if (!/^[a-zA-Z0-9 ]{1,64}$/.test(answer))
			return "Use only letters A-Z, digits and spaces.";
		// The allowlist above excludes regex metacharacters.
		const phrase = new RegExp(
			`(?<![\\p{L}\\p{N}_])${answer}(?![\\p{L}\\p{N}_])`,
			"u",
		);
		if (!phrase.test(citation === "A" ? data.a : data.b))
			return `Copy the exact wording from document ${citation}, including capitalization, or change the citation.`;
	}
}

function Field({
	label,
	value,
	limit,
	guidance,
	error,
	edit,
}: {
	label: string;
	value: string;
	limit: number;
	guidance?: string;
	error?: string;
	edit: (s: string) => void;
}) {
	const description = useId();
	const [touched, setTouched] = useState(false);
	const invalid = !!error && (touched || value.length > 0);
	return (
		<div>
			<label>
				{label}
				<textarea
					aria-invalid={invalid || undefined}
					aria-describedby={guidance ? description : undefined}
					onBlur={() => setTouched(true)}
					autoComplete="off"
					spellCheck={false}
					rows={limit > 240 ? 4 : 2}
					maxLength={limit}
					value={value}
					onChange={(e) => edit(e.target.value)}
				/>
			</label>
			{guidance && (
				<div id={description} aria-live="polite">
					{invalid ? (
						<strong className="answer-error">
							Expected answer error. {error}
						</strong>
					) : (
						<small>{guidance}</small>
					)}
				</div>
			)}
			<small>
				{value.length} / {limit}
			</small>
		</div>
	);
}

function Order({
	input,
	change,
}: {
	input: Extraction;
	change: (v: Extraction) => void;
}) {
	const { expected } = input;
	return (
		<>
			<small>
				Use clips, bolts or washers. Include a quantity (1–99) and urgency or
				leave either unspecified.
			</small>
			<Field
				label="Order note"
				limit={1200}
				value={input.note}
				edit={(note) => change({ ...input, note })}
			/>
			<label>
				<input
					type="checkbox"
					checked={!!expected}
					onChange={(e) =>
						change({
							note: input.note,
							expected: e.target.checked
								? { item: "clips", quantity: null, urgent: null }
								: undefined,
						})
					}
				/>
				Grade against expected fields
			</label>
			{expected && (
				<>
					<label>
						Expected item
						<select
							value={expected.item}
							onChange={(e) =>
								change({
									...input,
									expected: {
										...expected,
										item: e.target.value as typeof expected.item,
									},
								})
							}
						>
							{["clips", "bolts", "washers"].map((item) => (
								<option key={item}>{item}</option>
							))}
						</select>
					</label>
					<label>
						Expected quantity
						<select
							value={expected.quantity ?? ""}
							onChange={(e) =>
								change({
									...input,
									expected: {
										...expected,
										quantity: Number(e.target.value) || null,
									},
								})
							}
						>
							<option value="">Unspecified (null)</option>
							{Array.from({ length: 99 }, (_, i) => i + 1).map((count) => (
								<option key={count}>{count}</option>
							))}
						</select>
					</label>
					<label>
						Expected urgency
						<select
							value={String(expected.urgent)}
							onChange={(e) =>
								change({
									...input,
									expected: {
										...expected,
										urgent:
											e.target.value === "null"
												? null
												: e.target.value === "true",
									},
								})
							}
						>
							<option value="null">Unspecified (null)</option>
							<option value="true">Urgent</option>
							<option value="false">Not urgent</option>
						</select>
					</label>
					<small>
						Unspecified means the model must return null for that field.
					</small>
				</>
			)}
		</>
	);
}

function Packet({
	input,
	change,
}: {
	input: Documents;
	change: (v: Documents) => void;
}) {
	const { expected } = input;
	return (
		<>
			<Field
				label="Document A"
				limit={600}
				value={input.a}
				edit={(a) => change({ ...input, a })}
			/>
			<Field
				label="Document B"
				limit={600}
				value={input.b}
				edit={(b) => change({ ...input, b })}
			/>
			<Field
				label="Question"
				limit={240}
				value={input.question}
				edit={(question) => change({ ...input, question })}
			/>
			<label>
				Grading
				<select
					value={!expected ? "none" : expected.citation ? "answer" : "abstain"}
					onChange={(e) => {
						const mode = e.target.value;
						change({
							...input,
							expected:
								mode === "none"
									? undefined
									: mode === "answer"
										? { answer: "", citation: "A" }
										: { answer: null, citation: null },
						});
					}}
				>
					<option value="none">Ungraded</option>
					<option value="answer">Expect an answer and citation</option>
					<option value="abstain">Expect abstention (both null)</option>
				</select>
			</label>
			{expected?.citation && (
				<>
					<label>
						Citation
						<select
							value={expected.citation}
							onChange={(e) =>
								change({
									...input,
									expected: {
										...expected,
										citation: e.target.value as "A" | "B",
									},
								})
							}
						>
							<option>A</option>
							<option>B</option>
						</select>
					</label>
					<Field
						label="Expected answer"
						guidance="Copy an exact phrase from the cited document using only letters A-Z, digits and spaces."
						error={answerError(input)}
						limit={64}
						value={expected.answer}
						edit={(answer) =>
							change({ ...input, expected: { ...expected, answer } })
						}
					/>
				</>
			)}
		</>
	);
}

export function CustomCase({
	input,
	change,
}: {
	input: CustomInput;
	change: (v: CustomInput) => void;
}) {
	const error = inputError(input);
	return (
		<>
			<small>
				Use fictional data only. Never enter secrets or personal details.
				Starting a run saves the input, expected values and results in local
				history until you delete the run.
			</small>
			{"note" in input ? (
				<Order input={input} change={change} />
			) : (
				<Packet input={input} change={change} />
			)}
			{error && <small role="status">{error}</small>}
		</>
	);
}
