import { useState, useCallback, useRef, useEffect } from 'react';
import {
  AppSettings, PipelineStatus, EngineStatus, LatencyStats, LogEntry, LogLevel,
  STT_MODEL_INFO, TTS_MODEL_INFO, SPEECHT5_EMBEDDINGS,
} from '@/lib/types';

// ─── Text chunking for streaming TTS ────────────────────────────────────────
function chunkText(text: string, wordsPerChunk: number): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (!sentences) return text.trim() ? [text.trim()] : [];

  const chunks: string[] = [];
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

// ─── Hook ───────────────────────────────────────────────────────────────────
export function usePipeline(settings: AppSettings) {
  const [status, setStatus] = useState<PipelineStatus>('idle');
  const [sttStatus, setSttStatus] = useState<EngineStatus>('unloaded');
  const [ttsStatus, setTtsStatus] = useState<EngineStatus>('unloaded');
  const [transcription, setTranscription] = useState('');
  const [response, setResponse] = useState('');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [latencyStats, setLatencyStats] = useState<LatencyStats>({
    vadTime: 0, sttTime: 0, llmTime: 0, ttsTime: 0, totalTime: 0, ttsChunkInfo: '',
  });

  const sttWorker = useRef<Worker | null>(null);
  const ttsWorker = useRef<Worker | null>(null);
  const sttStartTime = useRef(0);
  const ttsStartTime = useRef(0);
  const pipelineStartTime = useRef(0);

  // Audio queue
  const audioQueue = useRef<{ audio: Float32Array; sampleRate: number; idx: number; total: number }[]>([]);
  const isPlaying = useRef(false);
  const audioCtx = useRef<AudioContext | null>(null);
  const ttsChunksTotal = useRef(0);
  const ttsChunksDone = useRef(0);

  // Always-current settings ref so callbacks see latest mode
  const settingsRef = useRef(settings);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  // ── Logging ──
  const addLog = useCallback((msg: string, level: LogLevel = 'info') => {
    const ts = new Date().toLocaleTimeString('en-GB', { hour12: false });
    setLogs(prev => [...prev.slice(-99), { ts, msg, level }]);
  }, []);

  // ── Ensure worker exists (lazy) ──
  const ensureSttWorker = useCallback(() => {
    if (sttWorker.current) return sttWorker.current;
    const w = new Worker(new URL('./workers/stt-worker.js', import.meta.url));
    w.onmessage = (e) => {
      const { type, data } = e.data;
      if (type === 'log') addLog(data, 'info');
      else if (type === 'progress') { /* download progress, could surface */ }
      else if (type === 'ready') {
        setSttStatus('ready');
        addLog(`STT ready (${data?.device || 'wasm'})`, 'success');
      }
      else if (type === 'error') {
        setSttStatus('error');
        addLog(data, 'error');
      }
      else if (type === 'complete') {
        const text = Array.isArray(data) ? data[0]?.text : data?.text;
        handleSttResult(text || '');
      }
    };
    sttWorker.current = w;
    return w;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLog]);

  const ensureTtsWorker = useCallback(() => {
    if (ttsWorker.current) return ttsWorker.current;
    const w = new Worker(new URL('./workers/tts-worker.js', import.meta.url));
    w.onmessage = (e) => {
      const { type, data } = e.data;
      if (type === 'log') addLog(data, 'info');
      else if (type === 'progress') { /* download progress */ }
      else if (type === 'ready') {
        setTtsStatus('ready');
        addLog(`TTS ready (${data?.device || 'wasm'})`, 'success');
      }
      else if (type === 'error') {
        setTtsStatus('error');
        addLog(data, 'error');
      }
      else if (type === 'complete') {
        handleTtsResult(data);
      }
    };
    ttsWorker.current = w;
    return w;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLog]);

  // ── Audio playback queue ──
  const processAudioQueue = useCallback(async () => {
    if (isPlaying.current || audioQueue.current.length === 0) return;
    isPlaying.current = true;
    setStatus('speaking');

    const item = audioQueue.current.shift()!;
    if (!audioCtx.current) {
      audioCtx.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    if (audioCtx.current.state === 'suspended') await audioCtx.current.resume();

    const { audio, sampleRate, idx, total } = item;
    setLatencyStats(prev => ({ ...prev, ttsChunkInfo: total > 1 ? `Playing chunk ${idx + 1}/${total}` : '' }));

    const buf = audioCtx.current.createBuffer(1, audio.length, sampleRate);
    buf.copyToChannel(new Float32Array(audio), 0);
    const src = audioCtx.current.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.current.destination);
    src.onended = () => {
      isPlaying.current = false;
      if (audioQueue.current.length > 0) {
        processAudioQueue();
      } else {
        setStatus('ready');
        setLatencyStats(prev => ({ ...prev, ttsChunkInfo: '' }));
      }
    };
    src.start(0);
  }, []);

  // ── Handle STT result → dispatch to LLM or just show ──
  const handleSttResult = useCallback((text: string) => {
    const sttEnd = performance.now();
    const sttMs = Math.round(sttEnd - sttStartTime.current);
    setTranscription(text);
    setLatencyStats(prev => ({ ...prev, sttTime: sttMs }));
    addLog(`STT result (${sttMs}ms): "${text.slice(0, 80)}"`, 'success');

    if (!text.trim()) { setStatus('ready'); return; }

    const mode = settingsRef.current.pipelineMode;
    if (mode === 'stt-only') {
      addLog('STT-only mode — not sending to LLM', 'info');
      setStatus('ready');
      return;
    }

    // Full pipeline → call LLM
    runLLM(text);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLog]);

  // ── Handle TTS result → queue audio ──
  const handleTtsResult = useCallback((data: any) => {
    const ttsEnd = performance.now();
    const ttsMs = Math.round(ttsEnd - ttsStartTime.current);
    ttsChunksDone.current++;
    setLatencyStats(prev => ({
      ...prev,
      ttsTime: ttsMs,
      totalTime: Math.round(ttsEnd - pipelineStartTime.current),
    }));
    addLog(`TTS chunk ${data.chunkIndex + 1} done (${ttsMs}ms, ${data.audio?.length} samples)`, 'success');
    if (data.audio) {
      audioQueue.current.push({
        audio: data.audio,
        sampleRate: data.sampling_rate,
        idx: data.chunkIndex,
        total: ttsChunksTotal.current,
      });
      processAudioQueue();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processAudioQueue, addLog]);

  // ── Get speaker embeddings URL for current TTS config ──
  const getSpeakerEmbeddings = useCallback(() => {
    const cfg = TTS_MODEL_INFO[settings.tts.model];
    if (cfg.speaker_embeddings_base) {
      return `${cfg.speaker_embeddings_base}${settings.tts.voice}.bin`;
    }
    // SpeechT5 uses generic embeddings
    return SPEECHT5_EMBEDDINGS;
  }, [settings.tts.model, settings.tts.voice]);

  // ── Send text chunks to TTS worker ──
  const sendToTTS = useCallback((text: string) => {
    const w = ttsWorker.current;
    if (!w || ttsStatus !== 'ready') {
      addLog('TTS not loaded, skipping', 'warn');
      return;
    }

    const chunks = settings.tts.streamingEnabled
      ? chunkText(text, settings.tts.wordsPerChunk)
      : [text];

    ttsChunksTotal.current = chunks.length;
    ttsChunksDone.current = 0;
    addLog(`TTS: splitting into ${chunks.length} chunk(s)`, 'info');

    chunks.forEach((chunk, i) => {
      ttsStartTime.current = performance.now();
      w.postMessage({
        type: 'generate',
        data: {
          text: chunk,
          speaker_embeddings: getSpeakerEmbeddings(),
          steps: settings.tts.steps,
          speed: settings.tts.speed,
          chunkIndex: i,
        },
      });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, ttsStatus, getSpeakerEmbeddings, addLog]);

  // ── LLM streaming call ──
  const runLLM = useCallback(async (text: string) => {
    setStatus('processing_llm');
    const llmStart = performance.now();
    addLog(`LLM: sending to ${settings.llm.provider}...`, 'info');

    try {
      const body: any = {
        message: text,
        provider: settings.llm.provider,
      };
      if (settings.llm.provider === 'lmstudio') {
        body.endpoint = settings.llm.lmStudioEndpoint;
        body.model = settings.llm.lmStudioModel;
      } else {
        body.apiKey = settings.llm.groqApiKey;
        body.model = settings.llm.groqModel;
      }

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(err);
      }
      if (!res.body) throw new Error('No response body');

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let fullResponse = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        fullResponse += decoder.decode(value, { stream: true });
        setResponse(fullResponse);
      }

      const llmEnd = performance.now();
      const llmMs = Math.round(llmEnd - llmStart);
      setLatencyStats(prev => ({ ...prev, llmTime: llmMs }));
      addLog(`LLM done (${llmMs}ms, ${fullResponse.split(/\s+/).length} words)`, 'success');

      // Now send full response to TTS
      if (settings.pipelineMode === 'full' && fullResponse.trim()) {
        setStatus('processing_tts');
        sendToTTS(fullResponse);
      } else {
        setStatus('ready');
      }
    } catch (err: any) {
      addLog(`LLM error: ${err.message}`, 'error');
      setStatus('ready');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, sendToTTS, addLog]);

  // ── Public API ──

  const loadSTT = useCallback(() => {
    const modelInfo = STT_MODEL_INFO[settings.stt.model];
    setSttStatus('loading');
    addLog(`Loading STT: ${modelInfo.label} (${modelInfo.size})...`, 'info');
    const w = ensureSttWorker();
    w.postMessage({
      type: 'load',
      data: { modelId: modelInfo.id, device: settings.stt.device },
    });
  }, [settings.stt, ensureSttWorker, addLog]);

  const loadTTS = useCallback(() => {
    const modelInfo = TTS_MODEL_INFO[settings.tts.model];
    setTtsStatus('loading');
    addLog(`Loading TTS: ${modelInfo.label}...`, 'info');
    const w = ensureTtsWorker();
    w.postMessage({
      type: 'load',
      data: {
        modelId: modelInfo.id,
        device: settings.tts.device,
        wrapLang: modelInfo.wrapLang,
        embeddingsBase: modelInfo.speaker_embeddings_base,
      },
    });
  }, [settings.tts, ensureTtsWorker, addLog]);

  const testSTT = useCallback(async () => {
    if (sttStatus !== 'ready') { addLog('STT not loaded', 'warn'); return; }
    addLog('STT test: downloading JFK sample...', 'info');
    try {
      const url = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main/jfk.wav';
      const buf = await (await fetch(url)).arrayBuffer();
      // Decode in browser
      if (!audioCtx.current) audioCtx.current = new AudioContext();
      const decoded = await audioCtx.current.decodeAudioData(buf);
      const audio = decoded.getChannelData(0);
      // Resample to 16kHz if needed
      let samples = audio;
      if (decoded.sampleRate !== 16000) {
        const ratio = 16000 / decoded.sampleRate;
        const newLen = Math.round(audio.length * ratio);
        samples = new Float32Array(newLen);
        for (let i = 0; i < newLen; i++) {
          samples[i] = audio[Math.round(i / ratio)] || 0;
        }
      }
      sttStartTime.current = performance.now();
      sttWorker.current!.postMessage({ type: 'generate', data: { audio: samples } }, [samples.buffer]);
      addLog('STT test: transcribing...', 'info');
    } catch (e: any) {
      addLog(`STT test failed: ${e.message}`, 'error');
    }
  }, [sttStatus, addLog]);

  const testSTTWithMic = useCallback(async (durationSec: number = 5) => {
    if (sttStatus !== 'ready') { addLog('STT not loaded', 'warn'); return; }
    addLog(`STT mic test: recording ${durationSec}s from microphone...`, 'info');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { sampleRate: 16000, channelCount: 1 } });
      if (!audioCtx.current) audioCtx.current = new AudioContext({ sampleRate: 16000 });
      const source = audioCtx.current.createMediaStreamSource(stream);
      const processor = audioCtx.current.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];

      processor.onaudioprocess = (e) => {
        const data = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(data));
      };
      source.connect(processor);
      processor.connect(audioCtx.current.destination);

      addLog('Recording... speak now!', 'success');

      await new Promise(resolve => setTimeout(resolve, durationSec * 1000));

      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach(t => t.stop());

      // Combine chunks
      const totalLen = chunks.reduce((s, c) => s + c.length, 0);
      const combined = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) { combined.set(c, offset); offset += c.length; }

      // Resample to 16kHz if audioContext sample rate differs
      let samples = combined;
      const actualRate = audioCtx.current.sampleRate;
      if (actualRate !== 16000) {
        const ratio = 16000 / actualRate;
        const newLen = Math.round(combined.length * ratio);
        samples = new Float32Array(newLen);
        for (let i = 0; i < newLen; i++) {
          samples[i] = combined[Math.round(i / ratio)] || 0;
        }
      }

      addLog(`Recording done: ${samples.length} samples. Transcribing...`, 'info');
      sttStartTime.current = performance.now();
      sttWorker.current!.postMessage({ type: 'generate', data: { audio: samples } }, [samples.buffer]);
    } catch (e: any) {
      addLog(`STT mic test failed: ${e.message}`, 'error');
    }
  }, [sttStatus, addLog]);

  const testTTS = useCallback((text?: string) => {
    if (ttsStatus !== 'ready') { addLog('TTS not loaded', 'warn'); return; }
    const testText = text || 'Hello, this is a test of the text to speech engine.';
    addLog(`TTS test: "${testText.slice(0, 50)}..."`, 'info');
    ttsStartTime.current = performance.now();
    pipelineStartTime.current = performance.now();
    sendToTTS(testText);
  }, [ttsStatus, sendToTTS, addLog]);

  // Speak arbitrary text (TTS-only mode)
  const speakText = useCallback((text: string) => {
    if (!text.trim()) return;
    pipelineStartTime.current = performance.now();
    setStatus('processing_tts');
    sendToTTS(text);
  }, [sendToTTS]);

  // Start listening (for STT-only or full pipeline)
  const startListening = useCallback(() => {
    setStatus('listening');
    setTranscription('');
    setResponse('');
    pipelineStartTime.current = performance.now();
    addLog('Listening started...', 'info');
  }, [addLog]);

  // Process recorded audio through STT
  const processAudio = useCallback((audio: Float32Array) => {
    if (sttStatus !== 'ready' || !sttWorker.current) {
      addLog('STT not loaded', 'warn');
      return;
    }
    setStatus('processing_stt');
    sttStartTime.current = performance.now();
    addLog('Processing audio through STT...', 'info');
    sttWorker.current.postMessage({ type: 'generate', data: { audio } }, [audio.buffer]);
  }, [sttStatus, addLog]);

  // Chat-only (text → LLM → text)
  const chatText = useCallback((text: string) => {
    if (!text.trim()) return;
    pipelineStartTime.current = performance.now();
    setTranscription(text);
    runLLM(text);
  }, [runLLM]);

  const stopPipeline = useCallback(() => {
    audioQueue.current = [];
    isPlaying.current = false;
    setStatus('ready');
    addLog('Pipeline stopped', 'info');
  }, [addLog]);

  const cleanup = useCallback(() => {
    sttWorker.current?.terminate();
    sttWorker.current = null;
    ttsWorker.current?.terminate();
    ttsWorker.current = null;
    audioCtx.current?.close();
    audioCtx.current = null;
  }, []);

  return {
    status,
    sttStatus,
    ttsStatus,
    transcription,
    response,
    latencyStats,
    logs,
    loadSTT,
    loadTTS,
    testSTT,
    testSTTWithMic,
    testTTS,
    speakText,
    startListening,
    processAudio,
    chatText,
    stopPipeline,
    cleanup,
    addLog,
  };
}
