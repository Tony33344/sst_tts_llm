import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;

let instance = null;
let currentModelId = null;
let currentConfig = null; // { wrapLang, embeddingsBase }

self.addEventListener('message', async (event) => {
    const { type, data } = event.data;

    if (type === 'load') {
        // data: { modelId, device, wrapLang, embeddingsBase }
        try {
            const modelId = data.modelId;
            if (instance && currentModelId === modelId) {
                self.postMessage({ type: 'ready', data: { device: 'wasm' } });
                return;
            }
            instance = null;
            currentModelId = modelId;
            currentConfig = { wrapLang: data.wrapLang || null, embeddingsBase: data.embeddingsBase || null };

            self.postMessage({ type: 'log', data: `TTS: Loading ${modelId}...` });

            instance = await pipeline('text-to-speech', modelId, {
                quantized: false,
                progress_callback: (x) => self.postMessage({ type: 'progress', data: x }),
            });
            self.postMessage({ type: 'ready', data: { device: 'wasm' } });
        } catch (err) {
            self.postMessage({ type: 'error', data: `TTS load failed: ${err.message}` });
        }
    } else if (type === 'generate') {
        // data: { text, speaker_embeddings, steps, speed, chunkIndex }
        if (!instance) {
            self.postMessage({ type: 'error', data: 'TTS model not loaded' });
            return;
        }
        try {
            let inputText = data.text;
            if (currentConfig?.wrapLang) {
                inputText = `<${currentConfig.wrapLang}>${data.text}</${currentConfig.wrapLang}>`;
            }

            const genOptions = {};
            if (data.speaker_embeddings) genOptions.speaker_embeddings = data.speaker_embeddings;
            if (data.steps != null) genOptions.num_inference_steps = data.steps;
            if (data.speed != null) genOptions.speed = data.speed;

            const output = await instance(inputText, genOptions);

            self.postMessage({
                type: 'complete',
                data: {
                    audio: output.audio,
                    sampling_rate: output.sampling_rate,
                    chunkIndex: data.chunkIndex ?? -1,
                },
            }, [output.audio.buffer]);
        } catch (err) {
            self.postMessage({ type: 'error', data: `TTS generate failed: ${err.message}` });
        }
    }
});
