#!/usr/bin/env node

/**
 * Voice Sandbox CLI — Test STT, TTS, and LLM engines independently.
 *
 * Usage:
 *   node scripts/cli.mjs stt [--model whisper-tiny|moonshine] [--audio <url-or-path>]
 *   node scripts/cli.mjs tts [--model supertonic-2|supertonic-1|speecht5] [--text "Hello world"]
 *   node scripts/cli.mjs llm [--model llama-3-8b-8192|mixtral-8x7b-32768|gemma-7b-it] [--key <groq-key>] [--prompt "Hi"]
 *   node scripts/cli.mjs test-all [--key <groq-key>]
 */

import { pipeline, env } from '@huggingface/transformers';
import fs from 'fs';
import path from 'path';
import wavefilePkg from 'wavefile';
const { WaveFile } = wavefilePkg;

env.allowLocalModels = false;

// ─── Helpers ────────────────────────────────────────────────────────────────

function parseArgs() {
    const args = process.argv.slice(2);
    const command = args[0];
    const flags = {};
    for (let i = 1; i < args.length; i++) {
        if (args[i].startsWith('--') && i + 1 < args.length) {
            flags[args[i].slice(2)] = args[i + 1];
            i++;
        }
    }
    return { command, flags };
}

function timer() {
    const start = performance.now();
    return () => Math.round(performance.now() - start);
}

async function loadAudio(source) {
    let buffer;
    if (source.startsWith('http')) {
        console.log(`  Downloading audio: ${source}`);
        buffer = Buffer.from(await (await fetch(source)).arrayBuffer());
    } else {
        console.log(`  Reading audio: ${source}`);
        buffer = fs.readFileSync(source);
    }
    const wav = new WaveFile(buffer);
    wav.toBitDepth('32f');
    wav.toSampleRate(16000);
    let samples = wav.getSamples();
    if (Array.isArray(samples)) samples = samples[0];
    return new Float32Array(samples);
}

function saveWav(audio, sampleRate, filename) {
    const wav = new WaveFile();
    wav.fromScratch(1, sampleRate, '32f', audio);
    fs.writeFileSync(filename, wav.toBuffer());
    console.log(`  Saved: ${filename} (${audio.length} samples, ${sampleRate}Hz)`);
}

// ─── STT ────────────────────────────────────────────────────────────────────

const STT_MODELS = {
    'whisper-tiny': 'Xenova/whisper-tiny.en',
    'moonshine': 'onnx-community/moonshine-base-ONNX',
};

async function testSTT(modelKey, audioSource) {
    const modelId = STT_MODELS[modelKey];
    if (!modelId) {
        console.error(`Unknown STT model: ${modelKey}. Options: ${Object.keys(STT_MODELS).join(', ')}`);
        return false;
    }

    console.log(`\n━━━ STT Test: ${modelKey} (${modelId}) ━━━`);

    const t = timer();
    console.log(`  Loading model...`);
    const transcriber = await pipeline('automatic-speech-recognition', modelId, { dtype: 'fp32' });
    console.log(`  Model loaded in ${t()}ms`);

    const audioData = await loadAudio(audioSource);
    console.log(`  Audio: ${audioData.length} samples`);

    const t2 = timer();
    const output = await transcriber(audioData, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: false,
    });
    const inferMs = t2();

    const text = output.text || (Array.isArray(output) ? output[0]?.text : '');
    console.log(`  Result: "${text}"`);
    console.log(`  Inference: ${inferMs}ms`);

    if (text && text.trim().length > 0) {
        console.log(`  ✅ STT PASSED`);
        return true;
    } else {
        console.error(`  ❌ STT FAILED: empty output`);
        return false;
    }
}

// ─── TTS ────────────────────────────────────────────────────────────────────

const TTS_MODELS = {
    'supertonic-2': {
        id: 'onnx-community/Supertonic-TTS-2-ONNX',
        speaker_embeddings: 'https://huggingface.co/onnx-community/Supertonic-TTS-2-ONNX/resolve/main/voices/F1.bin',
        wrapLang: 'en',
        options: { num_inference_steps: 5, speed: 1.05 },
    },
    'supertonic-1': {
        id: 'onnx-community/Supertonic-TTS-ONNX',
        speaker_embeddings: 'https://huggingface.co/onnx-community/Supertonic-TTS-ONNX/resolve/main/voices/F1.bin',
        wrapLang: null,
        options: {},
    },
    'speecht5': {
        id: 'Xenova/speecht5_tts',
        speaker_embeddings: 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin',
        wrapLang: null,
        options: {},
    },
};

async function testTTS(modelKey, text) {
    const config = TTS_MODELS[modelKey];
    if (!config) {
        console.error(`Unknown TTS model: ${modelKey}. Options: ${Object.keys(TTS_MODELS).join(', ')}`);
        return false;
    }

    console.log(`\n━━━ TTS Test: ${modelKey} (${config.id}) ━━━`);

    const t = timer();
    console.log(`  Loading model...`);
    const synthesizer = await pipeline('text-to-speech', config.id, {
        dtype: 'fp32',
        quantized: false,
    });
    console.log(`  Model loaded in ${t()}ms`);

    let inputText = text;
    if (config.wrapLang) {
        inputText = `<${config.wrapLang}>${text}</${config.wrapLang}>`;
    }
    console.log(`  Input: "${inputText}"`);

    const t2 = timer();
    const output = await synthesizer(inputText, {
        speaker_embeddings: config.speaker_embeddings,
        ...config.options,
    });
    const inferMs = t2();

    console.log(`  Output: ${output.audio.length} samples @ ${output.sampling_rate}Hz`);
    console.log(`  Inference: ${inferMs}ms`);

    if (output.audio && output.audio.length > 0) {
        const outFile = `output_${modelKey}.wav`;
        saveWav(output.audio, output.sampling_rate, outFile);
        console.log(`  ✅ TTS PASSED`);
        return true;
    } else {
        console.error(`  ❌ TTS FAILED: empty audio`);
        return false;
    }
}

// ─── LLM ────────────────────────────────────────────────────────────────────

async function testLLM(modelId, apiKey, prompt) {
    console.log(`\n━━━ LLM Test: ${modelId} (Groq) ━━━`);

    if (!apiKey) {
        console.error(`  ❌ LLM SKIPPED: no --key provided. Get one at https://console.groq.com`);
        return false;
    }

    const t = timer();
    console.log(`  Sending prompt: "${prompt}"`);

    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
            model: modelId,
            messages: [
                { role: 'system', content: 'You are a helpful voice assistant. Keep responses concise.' },
                { role: 'user', content: prompt },
            ],
            max_tokens: 256,
            stream: false,
        }),
    });

    const data = await res.json();
    const latency = t();

    if (data.error) {
        console.error(`  ❌ LLM FAILED: ${data.error.message}`);
        return false;
    }

    const reply = data.choices?.[0]?.message?.content || '';
    console.log(`  Response: "${reply.slice(0, 200)}${reply.length > 200 ? '...' : ''}"`);
    console.log(`  Latency: ${latency}ms`);
    console.log(`  Tokens: prompt=${data.usage?.prompt_tokens}, completion=${data.usage?.completion_tokens}`);

    if (reply.trim().length > 0) {
        console.log(`  ✅ LLM PASSED`);
        return true;
    } else {
        console.error(`  ❌ LLM FAILED: empty response`);
        return false;
    }
}

// ─── Test All ───────────────────────────────────────────────────────────────

async function testAll(flags) {
    console.log('╔══════════════════════════════════════════════════╗');
    console.log('║        Voice Sandbox — Full Engine Test          ║');
    console.log('╚══════════════════════════════════════════════════╝');

    const audioUrl = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav';
    const ttsText = 'The quick brown fox jumps over the lazy dog.';
    const llmPrompt = 'Say hello in one sentence.';

    const results = {};

    // Test all STT models
    for (const key of Object.keys(STT_MODELS)) {
        try {
            results[`stt:${key}`] = await testSTT(key, audioUrl);
        } catch (e) {
            console.error(`  ❌ stt:${key} CRASHED: ${e.message}`);
            results[`stt:${key}`] = false;
        }
    }

    // Test all TTS models
    for (const key of Object.keys(TTS_MODELS)) {
        try {
            results[`tts:${key}`] = await testTTS(key, ttsText);
        } catch (e) {
            console.error(`  ❌ tts:${key} CRASHED: ${e.message}`);
            results[`tts:${key}`] = false;
        }
    }

    // Test LLM models
    const llmModels = ['llama-3-8b-8192', 'mixtral-8x7b-32768', 'gemma-7b-it'];
    for (const model of llmModels) {
        try {
            results[`llm:${model}`] = await testLLM(model, flags.key, llmPrompt);
        } catch (e) {
            console.error(`  ❌ llm:${model} CRASHED: ${e.message}`);
            results[`llm:${model}`] = false;
        }
    }

    // Summary
    console.log('\n╔══════════════════════════════════════════════════╗');
    console.log('║                   RESULTS                        ║');
    console.log('╚══════════════════════════════════════════════════╝');
    const passed = Object.values(results).filter(Boolean).length;
    const total = Object.keys(results).length;
    for (const [key, ok] of Object.entries(results)) {
        console.log(`  ${ok ? '✅' : '❌'} ${key}`);
    }
    console.log(`\n  Score: ${passed}/${total}`);
    return passed === total;
}

// ─── Main ───────────────────────────────────────────────────────────────────

async function main() {
    const { command, flags } = parseArgs();

    if (!command) {
        console.log(`
Voice Sandbox CLI — Test engines independently

Usage:
  node scripts/cli.mjs stt   [--model whisper-tiny|moonshine] [--audio <url-or-path>]
  node scripts/cli.mjs tts   [--model supertonic-2|supertonic-1|speecht5] [--text "Hello"]
  node scripts/cli.mjs llm   [--model llama-3-8b-8192] [--key <groq-api-key>] [--prompt "Hi"]
  node scripts/cli.mjs test-all [--key <groq-api-key>]

Examples:
  node scripts/cli.mjs stt --model whisper-tiny
  node scripts/cli.mjs tts --model supertonic-2 --text "Testing Supertonic"
  node scripts/cli.mjs llm --model llama-3-8b-8192 --key gsk_xxx --prompt "What is AI?"
  node scripts/cli.mjs test-all --key gsk_xxx
`);
        process.exit(0);
    }

    let ok = false;

    switch (command) {
        case 'stt': {
            const model = flags.model || 'whisper-tiny';
            const audio = flags.audio || 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav';
            ok = await testSTT(model, audio);
            break;
        }
        case 'tts': {
            const model = flags.model || 'supertonic-2';
            const text = flags.text || 'Hello, this is a test of the text to speech engine.';
            ok = await testTTS(model, text);
            break;
        }
        case 'llm': {
            const model = flags.model || 'llama-3-8b-8192';
            const prompt = flags.prompt || 'Say hello in one sentence.';
            ok = await testLLM(model, flags.key, prompt);
            break;
        }
        case 'test-all': {
            ok = await testAll(flags);
            break;
        }
        default:
            console.error(`Unknown command: ${command}`);
            process.exit(1);
    }

    process.exit(ok ? 0 : 1);
}

main().catch(e => {
    console.error('Fatal:', e);
    process.exit(1);
});
