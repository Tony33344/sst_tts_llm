# Modular Voice-to-Voice Sandbox

A high-performance, modular Voice-to-Voice AI Sandbox built with Next.js, Transformers.js, and ONNX Runtime. Swap STT and TTS models via the UI or test them independently with the CLI tool.

## Features

- **Modular Architecture** — swap STT, TTS and LLM engines at runtime.
- **Local Inference** — Whisper / Moonshine STT and Supertonic / SpeechT5 TTS run entirely in the browser via Web Workers.
- **WebGPU Acceleration** — workers auto-detect WebGPU and fall back to WASM.
- **Groq LLM Streaming** — ultra-fast conversational responses via LLaMA 3 / Mixtral / Gemma.
- **Real-time Latency Monitor** — VAD, STT, LLM, TTS timing displayed live.
- **GPU Status Badge** — header shows whether each engine is on WebGPU or WASM.
- **System Log Panel** — live engine log with colour-coded messages.
- **Zero-Copy Audio** — Transferable buffers between main thread and workers.
- **Standalone CLI** — test every engine independently from the terminal.

## Supported Models (verified working)

### Speech-to-Text
| Key | Model | Notes |
|-----|-------|-------|
| `whisper-tiny` | `Xenova/whisper-tiny.en` | Default, ~1.8s on CPU |
| `moonshine` | `onnx-community/moonshine-base-ONNX` | Fast edge model, ~0.9s on CPU |

### Text-to-Speech
| Key | Model | Notes |
|-----|-------|-------|
| `supertonic-2` | `onnx-community/Supertonic-TTS-2-ONNX` | Default, 44.1kHz, high quality |
| `supertonic-1` | `onnx-community/Supertonic-TTS-ONNX` | 44.1kHz, lighter variant |
| `speecht5` | `Xenova/speecht5_tts` | 16kHz, proven stable fallback |

### LLM (via Groq API)
| Key | Model |
|-----|-------|
| `llama-3-8b-8192` | LLaMA 3 8B |
| `mixtral-8x7b-32768` | Mixtral 8x7B |
| `gemma-7b-it` | Gemma 7B IT |

## Getting Started

```bash
npm install
npm run dev          # starts Next.js on http://localhost:3000
```

Open in browser, enter your **Groq API Key** in Settings sidebar, then click the mic.

## CLI Tool

Test engines independently without the browser:

```bash
# Test individual engines
node scripts/cli.mjs stt --model whisper-tiny
node scripts/cli.mjs stt --model moonshine
node scripts/cli.mjs tts --model supertonic-2 --text "Hello world"
node scripts/cli.mjs tts --model speecht5 --text "Hello world"
node scripts/cli.mjs llm --model llama-3-8b-8192 --key gsk_xxx --prompt "Hi"

# Test ALL engines at once
node scripts/cli.mjs test-all --key gsk_xxx
```

Generated WAV files are saved to the project root (e.g. `output_supertonic-2.wav`).

## Tech Stack

- **Framework**: Next.js 16 (App Router, Webpack mode)
- **Styling**: Tailwind CSS 4
- **Inference**: `@huggingface/transformers` v3, `onnxruntime-web`
- **VAD**: Silero VAD via `@ricky0123/vad-react`
- **Audio**: Web Audio API
- **LLM**: Groq SDK (streaming)

## Architecture

- **Workers** — STT and TTS run in separate Web Workers (`lib/workers/`) off the main thread.
- **WebGPU** — each worker probes for `navigator.gpu` and uses it when available, else WASM.
- **COOP/COEP** — headers set in `next.config.ts` to enable `SharedArrayBuffer`.
- **Sentence splitting** — LLM stream is chunked by sentence boundaries and dispatched to TTS incrementally for low-latency speech output.
