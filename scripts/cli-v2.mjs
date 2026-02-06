#!/usr/bin/env node

/**
 * Voice AI Terminal v2.0
 * Interactive CLI with startup menu, runtime commands, LM Studio + Groq, streaming TTS.
 */

import { pipeline, env } from '@huggingface/transformers';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import wavefilePkg from 'wavefile';
const { WaveFile } = wavefilePkg;

env.allowLocalModels = false;

// ═══════════════════════════════════════════════════════════════
// Config
// ═══════════════════════════════════════════════════════════════

const STT_MODELS = {
  1: { key: 'whisper-tiny',  id: 'Xenova/whisper-tiny.en',  label: 'Whisper Tiny',  size: '39MB'  },
  2: { key: 'whisper-base',  id: 'Xenova/whisper-base.en',  label: 'Whisper Base',  size: '74MB'  },
  3: { key: 'whisper-small', id: 'Xenova/whisper-small.en', label: 'Whisper Small', size: '244MB' },
  4: { key: 'moonshine',     id: 'onnx-community/moonshine-base-ONNX', label: 'Moonshine', size: '~60MB' },
};

const TTS_MODELS = {
  1: {
    key: 'supertonic-1', id: 'onnx-community/Supertonic-TTS-ONNX',
    label: 'Supertonic 1', size: '66MB',
    embBase: 'https://huggingface.co/onnx-community/Supertonic-TTS-ONNX/resolve/main/voices/',
    wrapLang: null,
  },
  2: {
    key: 'supertonic-2', id: 'onnx-community/Supertonic-TTS-2-ONNX',
    label: 'Supertonic 2', size: '~80MB',
    embBase: 'https://huggingface.co/onnx-community/Supertonic-TTS-2-ONNX/resolve/main/voices/',
    wrapLang: 'en',
  },
  3: {
    key: 'speecht5', id: 'Xenova/speecht5_tts',
    label: 'SpeechT5', size: '342MB',
    embBase: null, wrapLang: null,
  },
};

const TTS_PRESETS = {
  fast:     { steps: 2,  speed: 1.15 },
  balanced: { steps: 5,  speed: 1.05 },
  quality:  { steps: 15, speed: 1.0  },
  ultra:    { steps: 50, speed: 1.0  },
};

const SPEECHT5_EMB = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin';

// ═══════════════════════════════════════════════════════════════
// State
// ═══════════════════════════════════════════════════════════════

let state = {
  sttModel: null, sttInstance: null,
  ttsModel: null, ttsInstance: null,
  ttsPreset: 'balanced', ttsSteps: 5, ttsSpeed: 1.05, ttsVoice: 'M1',
  ttsChunkWords: 30, ttsStreamingEnabled: true,
  llmProvider: 'lmstudio', llmEndpoint: 'http://10.2.0.2:1234', llmModel: '',
  groqKey: '', groqModel: 'llama-3-8b-8192',
};

// ═══════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════

function timer() { const s = performance.now(); return () => Math.round(performance.now() - s); }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
function ask(q, def = '') {
  return new Promise(r => rl.question(q, a => r(a.trim() || def)));
}

function log(msg, type = 'info') {
  const colors = { info: '\x1b[36m', success: '\x1b[32m', error: '\x1b[31m', warn: '\x1b[33m' };
  const reset = '\x1b[0m';
  console.log(`${colors[type] || ''}${msg}${reset}`);
}

function saveWav(audio, sampleRate, filename) {
  const wav = new WaveFile();
  wav.fromScratch(1, sampleRate, '32f', audio);
  fs.writeFileSync(filename, wav.toBuffer());
  return filename;
}

async function loadAudio(source) {
  let buffer;
  if (source.startsWith('http')) {
    log(`  Downloading: ${source}`, 'info');
    buffer = Buffer.from(await (await fetch(source)).arrayBuffer());
  } else {
    buffer = fs.readFileSync(source);
  }
  const wav = new WaveFile(buffer);
  wav.toBitDepth('32f');
  wav.toSampleRate(16000);
  let samples = wav.getSamples();
  if (Array.isArray(samples)) samples = samples[0];
  return new Float32Array(samples);
}

function chunkText(text, wordsPerChunk) {
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences) return text.trim() ? [text.trim()] : [];
  const chunks = [];
  let current = '';
  for (const s of sentences) {
    const combined = current ? current + ' ' + s.trim() : s.trim();
    if (combined.split(/\s+/).length > wordsPerChunk && current) {
      chunks.push(current.trim());
      current = s.trim();
    } else {
      current = combined;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}

// ═══════════════════════════════════════════════════════════════
// LM Studio
// ═══════════════════════════════════════════════════════════════

async function lmStudioFetchModels(endpoint) {
  try {
    const res = await fetch(`${endpoint}/v1/models`, { signal: AbortSignal.timeout(5000) });
    const json = await res.json();
    return (json.data || []).map(m => m.id);
  } catch (e) {
    return null;
  }
}

async function llmChat(text) {
  if (state.llmProvider === 'lmstudio') {
    const url = `${state.llmEndpoint}/v1/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: state.llmModel,
        messages: [
          { role: 'system', content: 'You are a helpful voice assistant. Keep responses concise.' },
          { role: 'user', content: text },
        ],
        max_tokens: 1024,
        stream: false,
      }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error.message || JSON.stringify(json.error));
    return json.choices?.[0]?.message?.content || '';
  } else {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${state.groqKey}` },
      body: JSON.stringify({
        model: state.groqModel,
        messages: [
          { role: 'system', content: 'You are a helpful voice assistant. Keep responses concise.' },
          { role: 'user', content: text },
        ],
        max_tokens: 1024,
      }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error.message);
    return json.choices?.[0]?.message?.content || '';
  }
}

// ═══════════════════════════════════════════════════════════════
// Engine operations
// ═══════════════════════════════════════════════════════════════

async function loadSTT() {
  const m = state.sttModel;
  log(`[STT] Loading ${m.label} (${m.size})...`, 'info');
  const t = timer();
  state.sttInstance = await pipeline('automatic-speech-recognition', m.id, { dtype: 'fp32' });
  log(`[STT] ✓ ${m.label} loaded in ${t()}ms`, 'success');
}

async function loadTTS() {
  const m = state.ttsModel;
  log(`[TTS] Loading ${m.label} (${m.size})...`, 'info');
  const t = timer();
  state.ttsInstance = await pipeline('text-to-speech', m.id, { dtype: 'fp32', quantized: false });
  log(`[TTS] ✓ ${m.label} loaded in ${t()}ms`, 'success');
}

async function runSTT(audioSource) {
  if (!state.sttInstance) { log('[STT] Not loaded', 'error'); return null; }
  const audio = await loadAudio(audioSource);
  log(`[STT] Transcribing ${audio.length} samples...`, 'info');
  const t = timer();
  const out = await state.sttInstance(audio, { chunk_length_s: 30, stride_length_s: 5, return_timestamps: false });
  const text = out.text || '';
  log(`[STT] "${text}" (${t()}ms)`, 'success');
  return text;
}

function getSpeakerEmbeddings() {
  const m = state.ttsModel;
  if (m.embBase) return `${m.embBase}${state.ttsVoice}.bin`;
  return SPEECHT5_EMB;
}

async function runTTS(text) {
  if (!state.ttsInstance) { log('[TTS] Not loaded', 'error'); return null; }
  const m = state.ttsModel;

  let inputText = text;
  if (m.wrapLang) inputText = `<${m.wrapLang}>${text}</${m.wrapLang}>`;

  const opts = { speaker_embeddings: getSpeakerEmbeddings() };
  if (m.key.startsWith('supertonic')) {
    opts.num_inference_steps = state.ttsSteps;
    opts.speed = state.ttsSpeed;
  }

  const t = timer();
  const out = await state.ttsInstance(inputText, opts);
  const ms = t();
  log(`[TTS] Generated ${out.audio.length} samples @ ${out.sampling_rate}Hz (${ms}ms)`, 'success');
  return out;
}

async function runTTSStreaming(text) {
  if (!state.ttsStreamingEnabled) {
    const out = await runTTS(text);
    if (out) {
      const f = saveWav(out.audio, out.sampling_rate, 'output_tts.wav');
      log(`[TTS] Saved: ${f}`, 'success');
    }
    return;
  }

  const chunks = chunkText(text, state.ttsChunkWords);
  log(`[TTS] Streaming: ${chunks.length} chunks (${state.ttsChunkWords} words/chunk)`, 'info');

  const allAudio = [];
  let sampleRate = 22050;

  for (let i = 0; i < chunks.length; i++) {
    log(`[TTS] Chunk ${i + 1}/${chunks.length}: "${chunks[i].slice(0, 50)}..."`, 'info');
    const out = await runTTS(chunks[i]);
    if (out) {
      allAudio.push(out.audio);
      sampleRate = out.sampling_rate;
      const f = saveWav(out.audio, out.sampling_rate, `output_chunk_${i + 1}.wav`);
      log(`[TTS] Chunk ${i + 1} saved: ${f}`, 'success');
    }
  }

  // Stitch all chunks
  if (allAudio.length > 0) {
    const totalLen = allAudio.reduce((s, a) => s + a.length, 0);
    const combined = new Float32Array(totalLen);
    let offset = 0;
    for (const a of allAudio) { combined.set(a, offset); offset += a.length; }
    const f = saveWav(combined, sampleRate, 'output_full.wav');
    log(`[TTS] Full stitched output: ${f} (${totalLen} samples)`, 'success');
  }
}

// ═══════════════════════════════════════════════════════════════
// Interactive Startup Menu
// ═══════════════════════════════════════════════════════════════

async function startupMenu() {
  console.log('\n\x1b[1m╔════════════════════════════════════════╗');
  console.log('║     Voice AI Terminal - v2.0           ║');
  console.log('╚════════════════════════════════════════╝\x1b[0m\n');

  // ── STT Model ──
  console.log('┌─── STT Model ─────────────────────────┐');
  for (const [n, m] of Object.entries(STT_MODELS)) {
    console.log(`│  ${n}. ${m.label} (${m.size})${n === '1' ? ' ← default' : ''}`);
  }
  console.log('└────────────────────────────────────────┘');
  const sttChoice = await ask('  Select [1]: ', '1');
  state.sttModel = STT_MODELS[sttChoice] || STT_MODELS[1];

  // ── TTS Model ──
  console.log('\n┌─── TTS Model ─────────────────────────┐');
  for (const [n, m] of Object.entries(TTS_MODELS)) {
    console.log(`│  ${n}. ${m.label} (${m.size})${n === '1' ? ' ← default' : ''}`);
  }
  console.log('└────────────────────────────────────────┘');
  const ttsChoice = await ask('  Select [1]: ', '1');
  state.ttsModel = TTS_MODELS[ttsChoice] || TTS_MODELS[1];

  // ── Supertonic Settings ──
  if (state.ttsModel.key.startsWith('supertonic')) {
    console.log('\n┌─── Supertonic Settings ───────────────┐');
    const preset = await ask('  Preset (fast/balanced/quality/ultra) [balanced]: ', 'balanced');
    if (TTS_PRESETS[preset]) {
      state.ttsPreset = preset;
      state.ttsSteps = TTS_PRESETS[preset].steps;
      state.ttsSpeed = TTS_PRESETS[preset].speed;
    }
    const voice = await ask('  Voice (M1/F1/M2/F2) [M1]: ', 'M1');
    state.ttsVoice = ['M1', 'F1', 'M2', 'F2'].includes(voice.toUpperCase()) ? voice.toUpperCase() : 'M1';
    console.log('└────────────────────────────────────────┘');
  }

  // ── LLM Provider ──
  console.log('\n┌─── LLM Provider ─────────────────────┐');
  console.log('│  1. LM Studio (local)');
  console.log('│  2. Groq (cloud API)');
  console.log('└────────────────────────────────────────┘');
  const llmChoice = await ask('  Select [1]: ', '1');

  if (llmChoice === '2') {
    state.llmProvider = 'groq';
    state.groqKey = await ask('  Groq API Key: ');
    const gm = await ask('  Model [llama-3-8b-8192]: ', 'llama-3-8b-8192');
    state.groqModel = gm;
    log('  ✓ Groq configured', 'success');
  } else {
    state.llmProvider = 'lmstudio';
    state.llmEndpoint = await ask(`  Endpoint [${state.llmEndpoint}]: `, state.llmEndpoint);
    log('  Testing connection...', 'info');
    const models = await lmStudioFetchModels(state.llmEndpoint);
    if (!models) {
      log('  ✗ Connection failed. You can change endpoint later with llm-endpoint', 'warn');
    } else if (models.length === 0) {
      log('  ✓ Connected but no models loaded', 'warn');
    } else {
      log(`  ✓ Connected. Available models:`, 'success');
      models.forEach((m, i) => console.log(`    ${i + 1}. ${m}`));
      const mc = await ask(`  Select model [1]: `, '1');
      state.llmModel = models[parseInt(mc) - 1] || models[0];
    }
  }

  // ── Streaming TTS ──
  console.log('\n┌─── Streaming TTS ─────────────────────┐');
  const streamChoice = await ask('  Enable chunked streaming? (Y/n): ', 'y');
  state.ttsStreamingEnabled = streamChoice.toLowerCase() !== 'n';
  if (state.ttsStreamingEnabled) {
    const wpc = await ask(`  Words per chunk [${state.ttsChunkWords}]: `, String(state.ttsChunkWords));
    state.ttsChunkWords = parseInt(wpc) || 30;
  }
  console.log('└────────────────────────────────────────┘');

  // ── Load engines ──
  console.log('\n  Loading engines...');
  try { await loadSTT(); } catch (e) { log(`  [STT] Load failed: ${e.message}`, 'error'); }
  try { await loadTTS(); } catch (e) { log(`  [TTS] Load failed: ${e.message}`, 'error'); }

  const llmLabel = state.llmProvider === 'lmstudio'
    ? `LM Studio (${state.llmModel || 'no model'})`
    : `Groq (${state.groqModel})`;
  log(`  [LLM] ✓ ${llmLabel}`, 'success');

  showStatus();
}

function showStatus() {
  const stt = state.sttModel ? `${state.sttModel.label}` : 'none';
  const tts = state.ttsModel ? `${state.ttsModel.label}` : 'none';
  const ttsInfo = state.ttsModel?.key.startsWith('supertonic')
    ? `[steps=${state.ttsSteps},speed=${state.ttsSpeed},voice=${state.ttsVoice}]` : '';
  const llm = state.llmProvider === 'lmstudio'
    ? `LM Studio(${state.llmModel || '?'})`
    : `Groq(${state.groqModel})`;
  const stream = state.ttsStreamingEnabled ? `${state.ttsChunkWords} words/chunk` : 'off';

  console.log(`\n📊 STT=${stt} | TTS=${tts}${ttsInfo} | LLM=${llm} | Streaming=${stream}\n`);
}

// ═══════════════════════════════════════════════════════════════
// Runtime Command Loop
// ═══════════════════════════════════════════════════════════════

function showHelp() {
  console.log(`
\x1b[1mPipeline:\x1b[0m
  speak <text>         TTS only (text → speech → WAV)
  chat <text>          LLM only (text → response)
  test                 Full pipeline test (sample audio → STT → LLM → TTS)
  listen               STT test with sample audio

\x1b[1mTTS Settings:\x1b[0m
  tts-preset <name>    fast / balanced / quality / ultra
  tts-steps <1-50>     Manual quality steps
  tts-speed <0.5-1.5>  Speech speed
  tts-voice <name>     M1 / F1 / M2 / F2
  tts-voices           List available voices
  tts-settings         Show current TTS config
  tts-chunk <10-100>   Words per streaming chunk

\x1b[1mLLM Settings:\x1b[0m
  llm-endpoint <url>   Change LM Studio endpoint
  llm-model <name>     Change LLM model
  llm-models           List available models

\x1b[1mGeneral:\x1b[0m
  status               Show all engine status
  help                 Show this help
  exit                 Quit
`);
}

async function handleCommand(input) {
  const parts = input.trim().split(/\s+/);
  const cmd = parts[0]?.toLowerCase();
  const arg = parts.slice(1).join(' ');

  switch (cmd) {
    case 'speak': {
      if (!arg) { log('Usage: speak <text>', 'warn'); break; }
      await runTTSStreaming(arg);
      break;
    }
    case 'chat': {
      if (!arg) { log('Usage: chat <text>', 'warn'); break; }
      try {
        const t = timer();
        const reply = await llmChat(arg);
        log(`[LLM] (${t()}ms): ${reply}`, 'success');
      } catch (e) { log(`[LLM] Error: ${e.message}`, 'error'); }
      break;
    }
    case 'listen': {
      const src = arg || 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav';
      await runSTT(src);
      break;
    }
    case 'test': {
      log('=== Full Pipeline Test ===', 'info');
      const totalT = timer();

      // STT
      const src = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav';
      const text = await runSTT(src);
      if (!text) { log('STT failed, aborting', 'error'); break; }

      // LLM
      try {
        const t = timer();
        const reply = await llmChat(text);
        log(`[LLM] (${t()}ms): ${reply}`, 'success');

        // TTS
        await runTTSStreaming(reply);
      } catch (e) { log(`[LLM] Error: ${e.message}`, 'error'); }

      log(`[Total] ${totalT()}ms`, 'success');
      break;
    }
    case 'tts-preset': {
      if (!TTS_PRESETS[arg]) { log(`Unknown preset. Options: ${Object.keys(TTS_PRESETS).join(', ')}`, 'warn'); break; }
      state.ttsPreset = arg;
      state.ttsSteps = TTS_PRESETS[arg].steps;
      state.ttsSpeed = TTS_PRESETS[arg].speed;
      log(`TTS preset: ${arg} (steps=${state.ttsSteps}, speed=${state.ttsSpeed})`, 'success');
      break;
    }
    case 'tts-steps': {
      const n = parseInt(arg);
      if (!n || n < 1 || n > 50) { log('Usage: tts-steps <1-50>', 'warn'); break; }
      state.ttsSteps = n; state.ttsPreset = 'custom';
      log(`TTS steps: ${n}`, 'success');
      break;
    }
    case 'tts-speed': {
      const n = parseFloat(arg);
      if (!n || n < 0.5 || n > 1.5) { log('Usage: tts-speed <0.5-1.5>', 'warn'); break; }
      state.ttsSpeed = n; state.ttsPreset = 'custom';
      log(`TTS speed: ${n}`, 'success');
      break;
    }
    case 'tts-voice': {
      const v = arg.toUpperCase();
      if (!['M1', 'F1', 'M2', 'F2'].includes(v)) { log('Options: M1, F1, M2, F2', 'warn'); break; }
      state.ttsVoice = v;
      log(`TTS voice: ${v}`, 'success');
      break;
    }
    case 'tts-voices': {
      console.log('  Available voices: M1, F1, M2, F2');
      console.log(`  Current: ${state.ttsVoice}`);
      break;
    }
    case 'tts-settings': {
      console.log(`  Model: ${state.ttsModel?.label || 'none'}`);
      console.log(`  Preset: ${state.ttsPreset}`);
      console.log(`  Steps: ${state.ttsSteps}`);
      console.log(`  Speed: ${state.ttsSpeed}`);
      console.log(`  Voice: ${state.ttsVoice}`);
      console.log(`  Streaming: ${state.ttsStreamingEnabled ? `${state.ttsChunkWords} words/chunk` : 'off'}`);
      break;
    }
    case 'tts-chunk': {
      const n = parseInt(arg);
      if (!n || n < 10 || n > 100) { log('Usage: tts-chunk <10-100>', 'warn'); break; }
      state.ttsChunkWords = n;
      log(`TTS chunk size: ${n} words`, 'success');
      break;
    }
    case 'llm-endpoint': {
      if (!arg) { log('Usage: llm-endpoint <url>', 'warn'); break; }
      state.llmEndpoint = arg;
      state.llmProvider = 'lmstudio';
      const models = await lmStudioFetchModels(arg);
      if (models && models.length > 0) {
        log(`Connected. Models: ${models.join(', ')}`, 'success');
        state.llmModel = models[0];
      } else {
        log('Connection failed or no models', 'warn');
      }
      break;
    }
    case 'llm-model': {
      if (!arg) { log('Usage: llm-model <name>', 'warn'); break; }
      state.llmModel = arg;
      log(`LLM model: ${arg}`, 'success');
      break;
    }
    case 'llm-models': {
      if (state.llmProvider === 'lmstudio') {
        const models = await lmStudioFetchModels(state.llmEndpoint);
        if (models) { models.forEach((m, i) => console.log(`  ${i + 1}. ${m}`)); }
        else { log('Cannot connect to LM Studio', 'error'); }
      } else {
        console.log('  llama-3-8b-8192\n  mixtral-8x7b-32768\n  gemma-7b-it');
      }
      break;
    }
    case 'status': showStatus(); break;
    case 'help': showHelp(); break;
    case 'exit': case 'quit': case 'q':
      log('Goodbye!', 'info');
      process.exit(0);
    default:
      if (cmd) log(`Unknown command: ${cmd}. Type 'help' for commands.`, 'warn');
  }
}

// ═══════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════

async function main() {
  await startupMenu();

  console.log("Type 'help' for commands, 'exit' to quit.\n");

  const prompt = () => {
    rl.question('> ', async (input) => {
      if (input.trim()) {
        try { await handleCommand(input); }
        catch (e) { log(`Error: ${e.message}`, 'error'); }
      }
      prompt();
    });
  };
  prompt();
}

main().catch(e => { console.error('Fatal:', e); process.exit(1); });
