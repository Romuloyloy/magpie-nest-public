import { BookOpen, ChevronDown } from "lucide-react";

export const services: Record<string, string> = {
  checkout: "Checkout handles baskets, payments and receipts.",
  search: "Search helps shoppers find products in the catalog.",
  media: "Media handles uploads, images and thumbnail previews.",
  dispatch: "Dispatch delivers queued notifications.",
  ledger: "Ledger records and reconciles financial entries.",
  identity: "Identity handles sign-in, sessions and permissions.",
  archive: "Archive stores backups and restores files.",
  telemetry: "Telemetry collects monitoring signals. It has no runbook, so expect an abstention.",
};

export function ScenarioHelp({ scenario }: { scenario: string }) {
  return (
    <div className="scenarioHelp">
      <p id="scenario-help" aria-live="polite">
        {services[scenario] || "Choose a fictional service to investigate."}
      </p>
      <p id="seed-help">
        The seed is a number that picks one of five stories. Add 5 to repeat the story with a new timeline. The same scenario and seed give the same evidence.
      </p>
    </div>
  );
}

export function Guide() {
  return (
    <details className="guide">
      <summary>
        <BookOpen aria-hidden="true" />
        <strong>How the demo works</strong>
        <span>Can a local AI explain a fictional service problem using evidence?</span>
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="guideSteps">
        <section>
          <h2>What’s running?</h2>
          <p>
            Docker runs the app, database and Ollama, the local AI server. The services you
            investigate are fictional. No virtual machines are monitored or outages triggered.
          </p>
          <p>
            An incident is a case file with four clues: a change, a measurement, a log entry
            and a ticket describing the impact.
          </p>
        </section>
        <section>
          <h2>Try a flash sale</h2>
          <p>
            In Workbench choose <strong>checkout</strong>, variant 0 and select <strong>Start run</strong>. In Incidents use an unused multiple of five for the seed.
          </p>
          <p>
            All connection slots are busy, requests fail and nobody can order. Look for a
            critical outage, a possible shortage of connections and a suggestion to check
            active connections.
          </p>
        </section>
        <section>
          <h2>Check the answer</h2>
          <p>
            The app matches words to local guides called runbooks. Normally, Qwen3 estimates severity and a likely cause. Fake mode uses rules instead. Follow the citations to see whether
            the source supports the claim.
          </p>
          <p>
            Try <strong>telemetry</strong>. With no runbook, the app withholds a diagnosis before asking the model. Marking a report reviewed only saves your review status. Nothing is fixed automatically.
          </p>
        </section>
      </div>
    </details>
  );
}
