# Contributing to Buddhist Sanskrit Toolkit

Contributions improving Sanskrit phonological accuracy, Chandas prosody templates, Taishō Tripiṭaka textual citations, and OpenXML multi-script typesetting are welcome.

## Development & Verification

1. Clone the repository and install in editable mode (Python 3.10+, zero external runtime dependencies):
   ```bash
   pip install -e .
   ```
2. Run the full unit, negative-case, and schema validation suite:
   ```bash
   python -m unittest discover -s tests -v
   ```

## Terminology Rule Guidelines

- Built-in rules in `src/buddhist_sanskrit_toolkit/data/tang_terminology.json` focus strictly on Sanskrit-to-Chinese philology.
- Rules marked `"attestation": "attested"` must cite verifiable Taishō Tripiṭaka (`T`) scripture titles or text numbers; modern philological renderings must be explicitly tagged `"attestation": "modern_proposed"`.
- Keep rationales strictly factual (Sanskrit morphology, Chinese canon attestation, and editorial style convention) and include context exclusions (`exclude_contexts`) for two-character Chinese words that could otherwise match across word boundaries.
