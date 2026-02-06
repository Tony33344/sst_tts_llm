import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;

let instance = null;
let currentModelId = null;

self.addEventListener('message', async (event) => {
    const { type, data } = event.data;

    if (type === 'load') {
        try {
            const modelId = data.modelId;
            if (instance && currentModelId === modelId) {
                self.postMessage({ type: 'ready', data: { device: 'wasm' } });
                return;
            }
            instance = null;
            currentModelId = modelId;
            self.postMessage({ type: 'log', data: `STT: Loading ${modelId}...` });

            instance = await pipeline('automatic-speech-recognition', modelId, {
                progress_callback: (x) => self.postMessage({ type: 'progress', data: x }),
            });
            self.postMessage({ type: 'ready', data: { device: 'wasm' } });
        } catch (err) {
            self.postMessage({ type: 'error', data: `STT load failed: ${err.message}` });
        }
    } else if (type === 'generate') {
        if (!instance) {
            self.postMessage({ type: 'error', data: 'STT model not loaded' });
            return;
        }
        try {
            const output = await instance(data.audio);
            self.postMessage({ type: 'complete', data: output });
        } catch (err) {
            self.postMessage({ type: 'error', data: `STT inference failed: ${err.message}` });
        }
    }
});
