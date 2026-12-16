# ManaDash

## Run locally

Needs [uv](https://docs.astral.sh/uv/getting-started/installation/) and [Quarto](https://quarto.org/docs/get-started/).

```sh
uv sync                                      # install Python deps
uv run python -m src.backend.card_images     # fetch card metadata (once, for the deck viewer)
uv run quarto preview website                # serve on localhost with live reload
```

`uv run` uses the project's `.venv`, so no need to activate it.
