// ─── STT ────────────────────────────────────────────────────────────────────
export type STTModel = 'whisper-tiny' | 'whisper-base' | 'whisper-small' | 'moonshine';

export const STT_MODEL_INFO: Record<STTModel, { id: string; label: string; size: string }> = {
  'whisper-tiny':  { id: 'Xenova/whisper-tiny.en',  label: 'Whisper Tiny',  size: '39 MB'  },
  'whisper-base':  { id: 'Xenova/whisper-base.en',  label: 'Whisper Base',  size: '74 MB'  },
  'whisper-small': { id: 'Xenova/whisper-small.en',  label: 'Whisper Small', size: '244 MB' },
  'moonshine':     { id: 'onnx-community/moonshine-base-ONNX', label: 'Moonshine', size: '~60 MB' },
};

// ─── TTS ────────────────────────────────────────────────────────────────────
export type TTSModel = 'supertonic-1' | 'supertonic-2' | 'speecht5';
export type TTSVoice = 'M1' | 'F1' | 'M2' | 'F2';
export type TTSPreset = 'fast' | 'balanced' | 'quality' | 'ultra' | 'custom';

export const TTS_PRESETS: Record<Exclude<TTSPreset, 'custom'>, { steps: number; speed: number }> = {
  fast:     { steps: 2,  speed: 1.15 },
  balanced: { steps: 5,  speed: 1.05 },
  quality:  { steps: 15, speed: 1.0  },
  ultra:    { steps: 50, speed: 1.0  },
};

export interface TTSModelConfig {
  id: string;
  label: string;
  voices: string;
  speaker_embeddings_base: string | null;
  wrapLang: string | null;
}

export const TTS_MODEL_INFO: Record<TTSModel, TTSModelConfig> = {
  'supertonic-1': {
    id: 'onnx-community/Supertonic-TTS-ONNX',
    label: 'Supertonic 1 (default)',
    voices: 'M1,F1,M2,F2',
    speaker_embeddings_base: 'https://huggingface.co/onnx-community/Supertonic-TTS-ONNX/resolve/main/voices/',
    wrapLang: null,
  },
  'supertonic-2': {
    id: 'onnx-community/Supertonic-TTS-2-ONNX',
    label: 'Supertonic 2 (newest)',
    voices: 'M1,F1,M2,F2',
    speaker_embeddings_base: 'https://huggingface.co/onnx-community/Supertonic-TTS-2-ONNX/resolve/main/voices/',
    wrapLang: 'en',
  },
  'speecht5': {
    id: 'Xenova/speecht5_tts',
    label: 'SpeechT5 (fallback)',
    voices: 'default',
    speaker_embeddings_base: null,
    wrapLang: null,
  },
};

export const SPEECHT5_EMBEDDINGS = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/speaker_embeddings.bin';

// ─── LLM ────────────────────────────────────────────────────────────────────
export type LLMProvider = 'lmstudio' | 'groq';
export type GroqModel = 'llama-3-8b-8192' | 'mixtral-8x7b-32768' | 'gemma-7b-it';

// ─── Device ─────────────────────────────────────────────────────────────────
export type DeviceType = 'cpu' | 'gpu';

// ─── Pipeline ───────────────────────────────────────────────────────────────
export type PipelineMode = 'stt-only' | 'tts-only' | 'full';
export type PipelineStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'listening'
  | 'processing_stt'
  | 'processing_llm'
  | 'processing_tts'
  | 'speaking'
  | 'error';

export type EngineStatus = 'unloaded' | 'loading' | 'ready' | 'error';

// ─── Settings ───────────────────────────────────────────────────────────────
export interface STTSettings {
  model: STTModel;
  device: DeviceType;
}

export interface TTSSettings {
  model: TTSModel;
  device: DeviceType;
  voice: TTSVoice;
  preset: TTSPreset;
  steps: number;
  speed: number;
  streamingEnabled: boolean;
  wordsPerChunk: number;
}

export interface LLMSettings {
  provider: LLMProvider;
  lmStudioEndpoint: string;
  lmStudioModel: string;
  groqApiKey: string;
  groqModel: GroqModel;
}

export interface VADSettings {
  enabled: boolean;
  silenceMs: number;
}

export interface AppSettings {
  stt: STTSettings;
  tts: TTSSettings;
  llm: LLMSettings;
  vad: VADSettings;
  pipelineMode: PipelineMode;
}

// ─── Latency ────────────────────────────────────────────────────────────────
export interface LatencyStats {
  vadTime: number;
  sttTime: number;
  llmTime: number;
  ttsTime: number;
  totalTime: number;
  ttsChunkInfo: string;
}

// ─── Log ────────────────────────────────────────────────────────────────────
export type LogLevel = 'info' | 'success' | 'error' | 'warn';
export interface LogEntry {
  ts: string;
  msg: string;
  level: LogLevel;
}

// ─── Defaults ───────────────────────────────────────────────────────────────
export const DEFAULT_SETTINGS: AppSettings = {
  stt: { model: 'whisper-tiny', device: 'cpu' },
  tts: {
    model: 'supertonic-1',
    device: 'cpu',
    voice: 'M1',
    preset: 'balanced',
    steps: 5,
    speed: 1.05,
    streamingEnabled: true,
    wordsPerChunk: 30,
  },
  llm: {
    provider: 'lmstudio',
    lmStudioEndpoint: 'http://10.2.0.2:1234',
    lmStudioModel: '',
    groqApiKey: '',
    groqModel: 'llama-3-8b-8192',
  },
  vad: { enabled: true, silenceMs: 500 },
  pipelineMode: 'full',
};
