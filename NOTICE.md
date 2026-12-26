# Third-party components

The [MIT license](LICENSE) covers original project code and fictional data. Dependency and model licenses remain separate. Preserve upstream licenses, attribution and notices with redistributed copies.

Qwen3 4B and 8B, [Qwen3.5 4B](https://huggingface.co/Qwen/Qwen3.5-4B) and [Ministral 3 8B Instruct 2512](https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512) Q4_K_M are downloaded separately through Ollama. No model weights are bundled. Review the license returned by `ollama show --license` for each exact tag before redistribution, retain the upstream Apache License 2.0 and applicable notices and document any modifications.

The runtime uses Python, FastAPI, Uvicorn, Pydantic, psycopg, PostgreSQL, pgvector and Ollama. The dashboard uses React and Lucide icons. See the pinned package manifests for dependency versions. Before distributing a binary image, inventory all transitive packages and preserve their notices including the icon license. This repository is a source distribution.
