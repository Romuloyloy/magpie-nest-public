import { BookOpen, Boxes, FileText, GitBranch } from "lucide-react";
import "./pipeline.css";

const stages = [
  ["Generate a case", "The case and seed reproduce four observations. In the flash sale example, an event announces the sale, a metric shows a full connection pool, a log records acquisition failures and a ticket reports no orders."],
  ["Find relevant guides", "A runbook is a versioned troubleshooting guide. With runbooks enabled, the app hashes words into vectors. PostgreSQL with pgvector ranks matching service sections by cosine similarity and returns the top results (up to three by default). This measures word overlap and can miss synonyms."],
  ["Build the prompt", "Choose triage-v4 to hide the ticket impact label from the model. The app combines versioned instructions, observations and any retrieved sections. Without runbooks, the model sees only the observations as evidence. Its suggested check is diagnostic only."],
  ["Generate a response", "Fake mode uses local rules. With Ollama, models run one at a time on the same case. Open Request payload in a result to inspect the captured input. A safety check can abstain before inference if evidence is insufficient."],
  ["Validate the response", "The API checks the JSON structure, required fields and citation references. A real source ID can still accompany an unsupported claim."],
  ["Compare with the answer key", "For IT, the app checks service, severity and whether to answer or abstain. A pass can come from an application guard. Read the diagnosis and check its evidence yourself."],
];

export function Pipeline({ fake = false }: { fake?: boolean }) {
  return (
    <div className="nest-flow">
      <div className="nf-intro">
        <GitBranch aria-hidden="true" />
        <div>
          <h2>What happens when you start a run?</h2>
          <p>{fake && <strong>Simulation active. Fake responses use rules and do not measure model performance. </strong>}The outages are fictional. No virtual machines are monitored and no repairs run. The answer key stays outside retrieval and the model prompt.</p>
        </div>
      </div>

      <div className="nf-grid">
        <section>
          <h2><Boxes aria-hidden="true" /> IT incident triage</h2>
          <ol>
            {stages.map(([title, text]) => (
              <li key={title}><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ol>
        </section>

        <div className="nf-side">
          <section>
            <h2><FileText aria-hidden="true" /> Structured data extraction</h2>
            <p>One dispatch note goes directly to the model. In Revised order, a correction overrides earlier details. The grader compares item, quantity and urgency, including nulls for missing values.</p>
          </section>
          <section>
            <h2><BookOpen aria-hidden="true" /> Grounded document Q&amp;A</h2>
            <p>Both documents and the question go directly to the model. The grader checks the exact whole-word phrase and source ID. Include units, counted nouns and essential modifiers. A reasonable paraphrase can fail. When neither document answers the question, both fields should be null.</p>
          </section>
          <section>
            <h2>Exact answers</h2>
            <p>Each case includes the rules and a problem. The model returns one JSON string field named answer. Case and punctuation count. Fake mode uses fixed samples for these categories.</p>
            <dl>
              <dt><b>Quantity reasoning</b></dt><dd>Combine quantities, discounts and remainders.</dd>
              <dt><b>Calendar calculations</b></dt><dd>Count days and convert fixed time offsets.</dd>
              <dt><b>Dependency planning</b></dt><dd>Order jobs or detect a cycle.</dd>
              <dt><b>Logical inference</b></dt><dd>Decide whether a claim follows, contradicts facts or remains open.</dd>
              <dt><b>Program tracing</b></dt><dd>Predict printed values without executing code.</dd>
              <dt><b>Table analysis</b></dt><dd>Group, filter and compare rows.</dd>
              <dt><b>Text transformations</b></dt><dd>Apply ordered edits while preserving literal data.</dd>
            </dl>
          </section>
          <section className="nf-key">
            <h2>Reading a result</h2>
            <p><b>Invalid</b> means no response passed validation. A <b>fail</b> means an accepted response missed a grading rule.</p>
            <p><b>Abstention</b> means declining to answer. That can be correct when evidence is missing.</p>
            <p><b>Ungraded</b> applies to accepted custom answers without a key. These trials stay out of the score. Check coverage before comparing models.</p>
          </section>
        </div>
      </div>

      <section>
        <h2>How the project is built</h2>
        <p>React and Vite power Workbench. A Python FastAPI backend coordinates the trials and stores snapshots in PostgreSQL. Docker Compose runs the stack locally.</p>
        <details>
          <summary>Start the local stack</summary>
          <p>With Python and Docker Compose ready, run this from the project folder for CPU mode. Replace <code>cpu</code> with <code>gpu</code> for NVIDIA passthrough.</p>
          <code className="nf-command">python scripts/stack.py cpu up -d --build --wait</code>
          <p>Startup does not download model weights. Follow the README to install a supported model. Keep the dashboard private.</p>
        </details>
        <details>
          <summary>Development agents and automated checks</summary>
          <p>Specialist coding agents worked on fixtures and the interface. The lead defined shared contracts, reviewed changes and integrated them. Deterministic code grades trials.</p>
          <p>GitHub Actions runs lint, tests, frontend builds and CPU/GPU configuration checks. A disposable database and fake model exercise migrations and run grading. Real inference quality needs separate local trials.</p>
        </details>
      </section>
    </div>
  );
}
