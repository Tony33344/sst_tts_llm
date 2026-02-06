
import { pipeline, env } from '@huggingface/transformers';
import fs from 'fs';
import path from 'path';
import wavefilePkg from 'wavefile';
const { WaveFile } = wavefilePkg;

// Skip local model checks
env.allowLocalModels = false;

async function verifySTT() {
    console.log('--- Verifying STT (Whisper Tiny) ---');
    const model_id = 'Xenova/whisper-tiny.en';
    console.log(`Loading model: ${model_id}...`);
    
    try {
        const transcriber = await pipeline('automatic-speech-recognition', model_id);
        
        // Download sample audio
        const url = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav';
        console.log(`Downloading sample audio from ${url}...`);
        
        const buffer = Buffer.from(await (await fetch(url)).arrayBuffer());
        
        // Decode WAV for Node.js
        const wav = new WaveFile(buffer);
        wav.toBitDepth('32f'); // Convert to 32-bit float
        wav.toSampleRate(16000); // Ensure 16kHz
        let samples = wav.getSamples();
        if (Array.isArray(samples)) {
            samples = samples[0]; // Stereo to mono
        }
        // WaveFile returns Float64Array for '32f' in some versions, cast to Float32Array
        const audioData = new Float32Array(samples);

        console.log('Running transcription...');
        const output = await transcriber(audioData);
        
        console.log('STT Result:', output);
        
        if (output && output.text && output.text.length > 0) {
            console.log('✅ STT Verification Passed!');
        } else {
            console.error('❌ STT Verification Failed: No text output.');
        }
    } catch (error) {
        console.error('❌ STT Verification Error:', error);
    }
}

async function verifyTTS() {
    console.log('\n--- Verifying TTS (SpeechT5) ---');
    const model_id = 'Xenova/speecht5_tts'; 
    console.log(`Loading model: ${model_id}...`);
    
    try {
        const synthesizer = await pipeline('text-to-speech', model_id, {
            quantized: false 
        });
        
        const text = "This is a real world test of the SpeechT5 text to speech engine.";
        console.log(`Generating audio for: "${text}"`);
        
        // SpeechT5 requires speaker embeddings
        const speaker_embeddings = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin';
        
        const output = await synthesizer(text, { speaker_embeddings });
        
        console.log('TTS Result Metadata:', {
            sampling_rate: output.sampling_rate,
            audio_length: output.audio.length
        });
        
        if (output.audio && output.audio.length > 0) {
            const wav = new WaveFile();
            wav.fromScratch(1, output.sampling_rate, '32f', output.audio);
            const fileName = 'output_speecht5.wav';
            fs.writeFileSync(fileName, wav.toBuffer());
            console.log(`✅ TTS Verification Passed! Saved to ${fileName}`);
        } else {
            console.error('❌ TTS Verification Failed: No audio output.');
        }

    } catch (error) {
        console.error('❌ TTS Verification Error:', error);
    }
}

async function main() {
    await verifySTT();
    await verifyTTS();
}

main();
