# Yellow Magpie Nest

Compare local models on [ten synthetic benchmarks](docs/V3.2.md). In the IT workflow, review incidents on your own machine. Generate a ticket with a timeline, metric and log, inspect an Ollama diagnosis alongside versioned runbook excerpts, then mark the report reviewed. When evidence is missing or contradictory, the service explains why it abstained. Nothing in a report executes commands.

## Explore the workspace

- **Workbench** starts comparisons and holds locally saved runs. Switching pages keeps your current setup until you reload.
- **Cases** lists the read-only Core Set and lets you [create](#create-a-category) or [import](#import-a-category) a local category.
- **Library** lets you filter 94 built-in examples and inspect inputs, answer keys and available IT guides. Switch to **Models** to check installed tags, quantization, sources and licenses. Browsing never starts inference.
- **Pipeline & Project** explains retrieval, prompts, validation and grading. Expand the setup and development notes for deployment and testing details.

The original IT screens remain under the footer links [Saved incidents](http://localhost:8040/#incidents) and [Frozen evaluation](http://localhost:8040/#evaluation). The archive is separate from Workbench history.

## Create a category

1. Open **Cases** and choose **Create category**. Give it a unique name and one shared instruction. For example, ask the model to count letters and reply with digits only.
2. Give each case a title, an input such as `fern` and the expected exact text `4`. Use **Add case** for more examples. Use original synthetic data only. Drafts stay in this tab's memory while you navigate. Reloading or closing the tab loses unsaved work.
3. Choose **Validate and preview**. Check your answers, including spaces and capitalization, then **Save category**. The app checks the format and uses your answers as the grading key. It cannot verify their correctness. Choose the category in **Workbench**.

Open a saved local category and choose **Create a copy with more cases** to extend it under a new name. Original cases, IDs and shared instruction carry over unchanged. Saved runs still refer to the original category. **Export JSON** downloads a portable file, including answers, without the local database ID. The editor and importer share the same limits and grader.

## Import a category

1. Open **Cases → Import category**. Copy the instructions into your preferred LLM and add a synthetic topic, or edit the [example JSON](frontend/public/category-example.json). The app never contacts a generator. Use only original, nonpersonal examples.
2. Save plain UTF-8 JSON as a `.json` file (48 KiB maximum). Follow the [v1 JSON Schema](frontend/public/category.schema.json). The server also checks duplicate keys, Unicode, unique case IDs, available category names and byte limits. Each string must contain a letter, number, punctuation mark or symbol. Avoid control or formatting characters in names. Names must be unique after Unicode normalization (NFKC), case folding and whitespace collapsing. Keep at most 32 imported categories.
3. Choose the file, review each input and expected answer, then confirm import. Validation checks the format. Verify the answers yourself. In **Workbench**, select the imported category and choose 1, 3 or 5 distinct cases as available.

Only the shared instruction and individual input go into the task prompt. The model must return one JSON string field called `answer`. The `exact-text-v1` grader compares the decoded string with `expected` including case, spaces and Unicode. Malformed responses are invalid. A valid mismatch fails. Fake mode always answers `simulation`. Imported text is data and cannot define executable graders.

Imports persist in the local database. Deleting an imported category keeps its saved runs, including prompts and answers. A new import gets its own identity even if the name is reused. An unavailable setup cannot be copied. Keep the original file to recreate a category.

## Try a matched comparison

In **Workbench**, pick a **Benchmark category** and choose **1, 3 or 5** distinct cases. Start with one case and one installed model. Review the input and click **Start run**. Compare the expected fields with each model's actual output. Expand **Request payload** to see what a local model received.

Turn on **Show differences** to focus on disagreements within a case and evidence mode. The full view is the default. Inspect individual trials for rejected responses and request details when available.

**Runbook coverage** counts reference sections included in the IT request after trimming. A match does not prove that the model cited the section or gave good advice. **Saved model profiles** shows setup and scoring versions on new runs. Copy a setup to try it again with current settings. The original result stays in history.

- **Structured data extraction** has six dispatch notes. Try **Revised order**. The correction supersedes the original quantity and urgency. All three fields must match, including null for missing information.
- **Grounded document Q&A** has six questions with two short documents each. Try **Return window** for an exact phrase and citation, or **Delivery schedule** where neither source gives the answer. Abstention requires two nulls. Exact matching can reject a reasonable paraphrase.
- **IT incident triage** has 40 cases and keeps its own prompt and runbook options. The **Frozen evaluation** archive remains a frozen IT benchmark.

Extraction and Q&A supply fixed text directly to every model. Neither uses retrieval. Their prompts are versioned and the app grades saved answers with deterministic rules. A valid but incorrect answer fails. An invalid response has no accepted answer. The success percentage counts passes over all planned trials, including invalid or unfinished trials.

### Try your own synthetic example

Choose extraction or document Q&A and tick **Custom case**. This runs one shared input across selected models. Turn it off to return to the 1/3/5 case picker. Random draws only use built-in examples.

- For extraction, enter a single-line order for clips, bolts or washers. Optionally grade the item, quantity (1 to 99 or unknown) and urgency (yes, no or unknown).
- For Q&A, enter two short documents and one question. Choose an exact answer phrase and its source, expect an abstention, or leave grading off. Expected abstention requires both answer and citation to be null.
- With grading off, accepted outputs show **Ungraded** and success shows **No score**. Coverage counts planned trials with an answer key. Invalid responses and timeouts remain separate.

Use fictional text only. Starting saves your input, optional answer key, requests and results in the local database. Copy setup restores the editor. A rerun creates another saved copy. To remove a saved copy, open **Rename or delete run** and confirm deletion. The app never adds custom cases to the built-in catalog.

### Try IT incident triage
 Select cases manually or draw a random set. Review the previews and reroll before starting. For a first example, select the checkout story about a flash sale. Read the four observations and expand **Runbook library**. A runbook is a versioned troubleshooting guide written for a fictional service. The library shows what is available. The report inspector shows the sections actually supplied and which ones the answer cites.

In **Prompt version**, keep **triage-v2** for the original instructions or select **triage-v3** to make the recommendation requirement explicit across the run. For a harder comparison, **triage-v4** removes the opening impact label from the provider ticket. The original incident remains available. Compare Ollama, guard and fake passes separately and inspect whether guided checks cite the reference section. [See the development experiment](docs/PROMPTS.md). Incidents and the frozen benchmark keep v2.

Select **Qwen3 4B** and **Qwen3 8B** under **Local models**, or try one of the seven experimental profiles listed below. Under **Runbook access**, tick **With runbooks**, **Without runbooks** or both. Two models and both modes make four trials per case. For five incidents, one model with both modes makes ten trials. The 12-trial cap blocks larger combinations without dropping cases. Each model sees the same observations, one request at a time. Without runbooks, the model gets no guide and its proposed check is diagnostic only.

Start the run. A full pool and failed orders point to pool exhaustion. Look for critical impact on checkout and a suggestion to check active connections. Compare that expectation with each answer. **Pass** checks only the service, severity and decision to answer or abstain. Read the diagnosis and evidence yourself. The system can pass by abstaining before any model call. The Ollama column counts accepted model answers. Guard and Fake count decisions made without inference.

Each launch saves a separate snapshot. Clone a setup to change it. Use fictional titles only. Deleting one run removes its saved trials. Deleting one original incident removes its associated reports and reviews. Neither changes the other collection. Stop requests take effect between trials. **Frozen evaluation** shows the frozen archive. Selected cases are exploratory, even when they reuse held-out examples. **Success** is system passes divided by planned trials with an answer key for that model and runbook mode. A pending, cancelled, timed-out or invalid trial does not earn a pass. Guard and fake decisions can pass without inference. This percentage does not measure diagnosis quality. See [workbench contracts and verification](docs/V2.md).

## What are we testing?

Can a local language model read a fictional service problem, explain its impact and suggest a check that the evidence supports? **An incident is a case file.** It can describe a total outage, a slowdown, a harmless advisory or conflicting signals. No real incident is created when you click **Generate & analyze**.

Docker runs the web app and API, PostgreSQL with pgvector, and Ollama on your computer. The eight services in the scenario menu exist only in synthetic records. There are no monitored virtual machines, live traffic, failed servers or connections to production systems. The model has no shell or repair tools.

```text
Scenario + seed  →  event + metric + log + ticket
                              ↓
                Local runbook search by shared words
                              ↓
                Evidence check → abstain if insufficient
                              ↓
                Qwen3 report → validation → human review
```

**Try checkout with seed 0** or another unused multiple of five. A flash sale drives up reservations (event). All connection slots are in use (100% metric). The app cannot get a connection (log), and no orders go through (ticket). That suggests a critical checkout outage and possible connection pool exhaustion. Open the numbered references to check the interpretation. Runbook R01 suggests checking active connections. Marking a report reviewed saves only that status.

**Scenario** selects a fictional service. Checkout handles orders, search finds products, media processes images, dispatch sends notifications, ledger records transactions, identity manages access, archive handles backups and telemetry collects monitoring signals. **Seed** is a repeatable input number. Its remainder after division by five selects a story. Seeds 0 and 5 use the same story with different timestamps. Some measurements also vary. An identical scenario and seed regenerate the same incident ID, so open the saved case or use a fresh seed.

**Try telemetry** to see a deliberate abstention. There is no telemetry runbook. The application skips inference when it finds no usable guidance or detects an explicitly conflicting ticket. Otherwise it supplies observations and up to three matching sections to Qwen3 through Ollama. Search uses hashed words and cosine similarity in pgvector, without a neural embedding model. Fake mode substitutes deterministic rules for inference.

**How to read the results.** The app checks report structure and citation IDs and copies the recommended check from the selected runbook. Those checks cannot prove a diagnosis. Compare the original ticket and timeline with the report. The Frozen evaluation archive shows saved comparisons, including tests without runbooks. Each case offers just one candidate service. Accuracy measures whether service and severity both matched the expected labels. It does not measure explanation quality or establish performance on live infrastructure. See [the evidence audit](docs/RESULTS.md).

### Inspect the data

In **Saved incidents**, open **Browse all 40 incident templates** to filter the generator’s [source rows](fixtures/templates.psv). Browsing never runs inference. Saved incidents are concrete instances with a seed and timeline. Expected answers live separately in the evaluation fixtures.

Open a saved incident and expand **Inspect evidence, model input and output**. Each new Ollama report includes the exact request JSON, all runbook sections retained for the prompt and the validated model fields before the app extracts the final check. The app stores no raw transport response or provider errors. Historical reports retain only their original snapshots. Guards and fake runs have no model payload.

Original incident analysis uses the configured model. Workbench uses the selected local registry profiles. Evaluation shows saved sequential trials, including comparisons on the same held-out split. See [reproduction commands](docs/EVALUATION.md).

## Run the local demo

Clone the public repository and enter the checkout. Already have the project? Start in its root and skip cloning.

```sh
git clone https://github.com/Romuloyloy/magpie-nest-public.git yellow-magpie-nest
cd yellow-magpie-nest
```

Extract the source ZIP or clone this repository. From its root, with Docker Engine running Linux containers and integrated Compose v2.30+ run:

```sh
docker compose up -d --build --wait
```

Open [Models](http://localhost:8040/#models). Startup fetches images and build dependencies, never model weights. No host Python, Node or Ollama needed. Choose **Download**, then **Queue download** on any other profiles you want. Allow internet access and enough Docker disk space for all selected models. Start small with Qwen3 4B. Allow more free memory than the download size for context, runtime and other services. CPU inference can be slow. In Workbench select an installed profile. For a simulation only, set `MODEL_PROVIDER=fake` in a local `.env` before startup. Fake mode disables weight changes.

For NVIDIA acceleration use this instead, with compatible hardware, a working NVIDIA driver and GPU passthrough configured in Docker (NVIDIA Container Toolkit on Linux, supported WSL2 GPU integration on Windows). Docker alone does not provide GPU support.

```sh
docker compose -f compose.yaml -f compose.gpu.yaml up -d --build --wait
```

Keep this single-worker app private on loopback. Downloads continue one at a time in selection order even after you close the tab. The queue lives in memory. Restarting the app service clears waiting downloads and the last results. **Remove from queue** drops a waiting entry immediately. Canceling the active download requires confirmation. After cancellation or failure the next entry starts automatically. Check each profile for its last result and retry failures manually. Benchmarks and model removal are blocked until the queue is empty and the active download ends.

Progress is per layer. Cancel closes the active pull connection. Ollama can keep partial chunks for retries and has no safe per-download cache deletion API. A model that finishes before cancellation stays installed. After an interruption refresh inventory and retry manually. Model changes and inference are mutually exclusive within this app. Confirmed removal deletes that tag from the persistent `yellow-magpie-weights` volume, including installations from previous versions. Shared layers may remain. Saved runs keep their original snapshots. Never share this volume between running servers or modify it externally during use. Set `WEIGHTS_VOLUME` to a unique name for a separate project. Never use `down -v` or prune project volumes. Compose now manages the named volume and may warn when reusing an older external volume.

**Canceled downloads and disk use.** Different abandoned downloads can accumulate. Retrying a model may reuse cached chunks. At startup the bundled Ollama can prune unused layers and partial files, skipping files modified within the last hour. For the default project only, after at least an hour of inactivity and with no runs, downloads or removals in progress, you can optionally run `docker compose restart ollama` from the project root. Use the same Compose project and file options as at startup. Cleanup is not guaranteed. Disabled pruning or corrupt manifests can prevent it.

Refresh the dashboard after pulling. **Missing** means the exact tag was absent. **Unknown** means local availability could not be confirmed. Both block launch. **Installed** verifies the local tag, not its accuracy or speed. See [V3 registry and hardware checks](docs/V3.md).

Open [the dashboard](http://localhost:8040). For the original flow, open **Saved incidents**, choose **checkout**, use a fresh multiple of five as the seed and click **Generate & analyze**. Follow a numbered citation, compare the symptom with the recommendation and mark reviewed. Try **telemetry** for a missing-runbook abstention. Retry after a dependency error to keep the same incident. Existing IDs return a conflict.

To change the original incident model, set `MODEL_TAG` in `.env` and repeat startup. Only use locally available tags. The default 8B profile runs at 4096 context with one request at a time. Initial startup may be slow. After image and weight downloads, ordinary use needs no external API.

Stop with `docker compose stop`. Resume with `the same startup command`. Reports and model files persist. Never share the weights volume with another running Ollama process.

### Register another installed model

In **Models → Add model**, select a trusted local tag on this project's Ollama server, check its digest and choose **Register model**. Registration never downloads weights. The picker excludes curated and already registered tags and conflicting digests. It lists up to 32 candidates with simple local `name:tag` names. Registration checks local completion metadata and looks for common Go or Jinja expressions that print the input. This heuristic may exclude valid templates and cannot prove a template uses the full prompt. Check the license and hardware needs yourself. Structured output and inference are untested. The local-v1 policy requests thinking off.

Optional example for a new download, only while the app and queue are idle. Use the same Compose project and file options as startup. This uses the internet and Docker disk space.

```sh
docker compose exec ollama ollama pull llama3.2:1b
```

Reopen the picker after installation. Up to eight registrations persist alongside the curated profiles. Never externally change tags or weights during use. A missing or changed digest blocks that registration. Restore the original tag and digest or **Unregister** and register again. Unregister leaves Ollama weights and historical runs intact. A new profile gets a fresh identity and must be selected explicitly when copying old setups. Registration is unavailable in fake mode.

## Developer checks

[Direct one AI-assisted change](docs/WORKFLOW.md) with a short brief and review the evidence.

Use a clean Python environment with `python -m pip install -r requirements.txt`. Run `ruff check backend benchmarks scripts tests` and `python -m pytest -q`. Database tests skip unless using a disposable database. In `frontend`, run `npm ci --ignore-scripts --no-audit --no-fund`, `npm run lint`, `npm test` and `npm run build`. CI also exercises the production image with disposable pgvector. Use `python scripts/check_project.py` on staged changes.

To make an import file, run `python -c "import json,pathlib; from backend.data import generate; pathlib.Path('example.json').write_text(json.dumps(generate('media', 7001)))"` and select it in the dashboard. Only canonical synthetic records are accepted. Never import operational or personal logs.

## Evidence and limits

- [Nest Reports](docs/RESEARCH.md) collects engineering experiments and reproduction files.
- [Results](docs/RESULTS.md) records bounded local comparisons and failure analysis. [Evaluation](docs/EVALUATION.md) describes the scoring protocol.
- [Fixtures](fixtures/README.md) explains the 24 development and 16 held-out variants. These have a single candidate service and explicit impact language.
- [API](docs/SPEC.md), [architecture](docs/ARCHITECTURE.md), [task log](docs/TASKS.md) and [delivery](docs/DELIVERY.md) explain how the pieces fit. Machine-readable OpenAPI is available at `/openapi.json`.
- [MIT](LICENSE) applies to project code. Review [third-party notices](NOTICE.md) before distribution.

For the original small profiles, plan for 16 GB RAM for CPU trials, or 32 GB RAM with 8 GB VRAM and 15 to 30 GB free storage. See [larger profile requirements](docs/V3.4.md) before downloading. These are provisional. CPU inference and minimum hardware have not been validated.
