"use client";

import React, { useState, useCallback, useRef } from 'react';
import { SettingsSidebar } from '@/components/SettingsSidebar';
import { LatencyMonitor } from '@/components/LatencyMonitor';
import { LogPanel } from '@/components/LogPanel';
import { AppSettings, DEFAULT_SETTINGS } from '@/lib/types';
import { usePipeline } from '@/lib/usePipeline';
import { Mic, Square, Menu, MessageSquare, Loader2, Send } from 'lucide-react';
import { clsx } from 'clsx';

export default function Home() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [pipelineRunning, setPipelineRunning] = useState(false);
  const [ttsInput, setTtsInput] = useState('');
  const [recording, setRecording] = useState(false);

  // Mic recording refs
  const micStream = useRef<MediaStream | null>(null);
  const micProcessor = useRef<ScriptProcessorNode | null>(null);
  const micSource = useRef<MediaStreamAudioSourceNode | null>(null);
  const micChunks = useRef<Float32Array[]>([]);
  const recAudioCtx = useRef<AudioContext | null>(null);

  const pipeline = usePipeline(settings);
  const {
    status, sttStatus, ttsStatus, transcription, response,
    latencyStats, logs, loadSTT, loadTTS, testSTT, testSTTWithMic, testTTS,
    speakText, startListening, processAudio, chatText, stopPipeline, addLog,
  } = pipeline;

  // ── Manual Record / Stop ──
  const startRecording = useCallback(async () => {
    try {
      addLog('Requesting microphone access...', 'info');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStream.current = stream;

      if (!recAudioCtx.current || recAudioCtx.current.state === 'closed') {
        recAudioCtx.current = new AudioContext();
      }
      if (recAudioCtx.current.state === 'suspended') {
        await recAudioCtx.current.resume();
      }

      const source = recAudioCtx.current.createMediaStreamSource(stream);
      const processor = recAudioCtx.current.createScriptProcessor(4096, 1, 1);
      micChunks.current = [];

      processor.onaudioprocess = (e) => {
        const data = e.inputBuffer.getChannelData(0);
        micChunks.current.push(new Float32Array(data));
      };

      source.connect(processor);
      processor.connect(recAudioCtx.current.destination);
      micSource.current = source;
      micProcessor.current = processor;

      setRecording(true);
      startListening();
      addLog('Recording... click Stop when done', 'success');
    } catch (e: any) {
      addLog(`Mic error: ${e.message}`, 'error');
    }
  }, [addLog, startListening]);

  const stopRecording = useCallback(() => {
    if (!recording) return;

    // Stop mic
    micProcessor.current?.disconnect();
    micSource.current?.disconnect();
    micStream.current?.getTracks().forEach(t => t.stop());
    micProcessor.current = null;
    micSource.current = null;
    micStream.current = null;
    setRecording(false);

    // Combine chunks
    const chunks = micChunks.current;
    const totalLen = chunks.reduce((s, c) => s + c.length, 0);
    if (totalLen === 0) {
      addLog('No audio recorded', 'warn');
      return;
    }
    const combined = new Float32Array(totalLen);
    let offset = 0;
    for (const c of chunks) { combined.set(c, offset); offset += c.length; }
    micChunks.current = [];

    // Resample to 16kHz
    const actualRate = recAudioCtx.current?.sampleRate || 48000;
    let samples = combined;
    if (actualRate !== 16000) {
      const ratio = 16000 / actualRate;
      const newLen = Math.round(combined.length * ratio);
      samples = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++) {
        samples[i] = combined[Math.round(i / ratio)] || 0;
      }
    }

    addLog(`Recorded ${(totalLen / actualRate).toFixed(1)}s (${samples.length} samples @16kHz). Transcribing...`, 'info');
    processAudio(samples);
  }, [recording, addLog, processAudio]);

  // ── Start/Stop pipeline ──
  const handleStart = useCallback(() => {
    if (pipelineRunning) {
      setPipelineRunning(false);
      if (recording) stopRecording();
      stopPipeline();
      addLog('Pipeline stopped', 'info');
      return;
    }

    // Validate engines loaded
    if (settings.pipelineMode === 'stt-only' && sttStatus !== 'ready') {
      addLog('Load STT first before starting', 'warn'); return;
    }
    if (settings.pipelineMode === 'tts-only' && ttsStatus !== 'ready') {
      addLog('Load TTS first before starting', 'warn'); return;
    }
    if (settings.pipelineMode === 'full') {
      if (sttStatus !== 'ready') { addLog('Load STT first', 'warn'); return; }
      if (ttsStatus !== 'ready') { addLog('Load TTS first', 'warn'); return; }
    }

    setPipelineRunning(true);
    addLog(`Pipeline started: ${settings.pipelineMode}`, 'success');
  }, [pipelineRunning, recording, settings, sttStatus, ttsStatus, stopRecording, stopPipeline, addLog]);

  // ── TTS text send ──
  const handleTTSSend = useCallback(() => {
    if (!ttsInput.trim()) return;
    if (settings.pipelineMode === 'tts-only') {
      speakText(ttsInput);
    } else {
      chatText(ttsInput);
    }
    setTtsInput('');
  }, [ttsInput, settings.pipelineMode, speakText, chatText]);

  const isProcessing = ['processing_stt', 'processing_llm', 'processing_tts'].includes(status);

  const statusLabel: Record<string, string> = {
    idle: 'Configure & Start',
    loading: 'Loading...',
    ready: 'Ready',
    listening: 'Recording...',
    processing_stt: 'Transcribing...',
    processing_llm: 'Thinking...',
    processing_tts: 'Generating speech...',
    speaking: 'Speaking...',
    error: 'Error',
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-black text-zinc-900 dark:text-zinc-100 flex overflow-hidden font-sans">
      <SettingsSidebar
        settings={settings}
        onSettingsChange={setSettings}
        isOpen={isSidebarOpen}
        setIsOpen={setIsSidebarOpen}
        sttStatus={sttStatus}
        ttsStatus={ttsStatus}
        onLoadSTT={loadSTT}
        onLoadTTS={loadTTS}
        onTestSTT={testSTT}
        onTestSTTWithMic={testSTTWithMic}
        onTestTTS={testTTS}
        onStart={handleStart}
        pipelineRunning={pipelineRunning}
      />

      <div className={clsx(
        "flex-1 flex flex-col transition-all duration-300 relative h-screen overflow-hidden",
        isSidebarOpen ? "ml-[340px]" : "ml-0"
      )}>
        {/* Header */}
        <header className="h-14 border-b border-zinc-200 dark:border-zinc-800 flex items-center px-6 bg-white dark:bg-black z-10">
          {!isSidebarOpen && (
            <button onClick={() => setIsSidebarOpen(true)}
              className="mr-4 p-2 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-md">
              <Menu className="w-5 h-5" />
            </button>
          )}
          <h1 className="text-lg font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
            Voice Sandbox
          </h1>
          <div className="ml-auto flex items-center gap-3">
            <div className={clsx(
              "flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border",
              pipelineRunning
                ? "bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-600 dark:text-green-400"
                : "bg-zinc-100 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-500"
            )}>
              {isProcessing && <Loader2 className="w-3 h-3 animate-spin" />}
              {recording ? 'Recording...' : (statusLabel[status] || status)}
            </div>
            {latencyStats.ttsChunkInfo && (
              <div className="px-2 py-1 rounded-full bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-xs text-blue-600 dark:text-blue-400">
                {latencyStats.ttsChunkInfo}
              </div>
            )}
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 flex flex-col items-center justify-center p-6 overflow-y-auto">
          <div className="w-full max-w-3xl space-y-6">

            {/* Transcription bubble */}
            {settings.pipelineMode !== 'tts-only' && (
              <div className={clsx(
                "p-5 rounded-2xl border transition-all",
                transcription
                  ? "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 shadow-sm"
                  : "border-dashed border-zinc-300 dark:border-zinc-700 text-center"
              )}>
                <div className="text-[11px] text-zinc-500 mb-1 font-semibold uppercase tracking-wider">You said</div>
                <p className="text-lg font-medium">
                  {transcription || (pipelineRunning ? 'Click the mic to record' : 'Start pipeline to begin')}
                </p>
              </div>
            )}

            {/* AI Response bubble */}
            {settings.pipelineMode === 'full' && response && (
              <div className="p-5 rounded-2xl border bg-blue-50 dark:bg-blue-900/20 border-blue-100 dark:border-blue-800/30 shadow-sm">
                <div className="text-[11px] text-blue-600 dark:text-blue-400 mb-1 font-semibold uppercase tracking-wider flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> AI Response
                </div>
                <p className="text-lg font-medium leading-relaxed">{response}</p>
              </div>
            )}

            {/* TTS-only text input */}
            {settings.pipelineMode === 'tts-only' && pipelineRunning && (
              <div className="p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm">
                <div className="text-[11px] text-zinc-500 mb-2 font-semibold uppercase tracking-wider">Type text to speak</div>
                <div className="flex gap-2">
                  <textarea value={ttsInput} onChange={e => setTtsInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleTTSSend(); } }}
                    placeholder="Enter text here..."
                    className="flex-1 p-3 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm resize-none h-24 outline-none focus:ring-2 focus:ring-blue-500" />
                  <button onClick={handleTTSSend} disabled={!ttsInput.trim() || status === 'speaking'}
                    className="px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium disabled:opacity-50">
                    <Send className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {/* Record / Stop button for STT and Full modes */}
            {settings.pipelineMode !== 'tts-only' && pipelineRunning && (
              <div className="flex flex-col items-center gap-4 py-6">
                <button
                  onClick={recording ? stopRecording : startRecording}
                  disabled={isProcessing || status === 'speaking'}
                  className={clsx(
                    "w-24 h-24 rounded-full flex items-center justify-center transition-all shadow-xl cursor-pointer",
                    recording
                      ? "bg-red-500 hover:bg-red-600 scale-110 animate-pulse ring-4 ring-red-500/30"
                      : isProcessing
                        ? "bg-blue-500 ring-4 ring-blue-500/20 cursor-wait"
                        : status === 'speaking'
                          ? "bg-green-500 ring-4 ring-green-500/20 cursor-wait"
                          : "bg-zinc-800 dark:bg-white hover:scale-105 ring-4 ring-zinc-500/10"
                  )}
                >
                  {recording ? (
                    <Square className="w-8 h-8 text-white fill-current" />
                  ) : isProcessing ? (
                    <Loader2 className="w-8 h-8 text-white animate-spin" />
                  ) : (
                    <Mic className="w-8 h-8 text-white dark:text-black" />
                  )}
                </button>
                <span className="text-sm text-zinc-500 font-medium">
                  {recording ? 'Click to stop recording' :
                   isProcessing ? 'Processing...' :
                   status === 'speaking' ? 'Playing audio...' :
                   'Click mic to record'}
                </span>
              </div>
            )}

            {/* Not running prompt */}
            {!pipelineRunning && (
              <div className="text-center py-12 text-zinc-400">
                <p className="text-lg font-medium mb-2">Configure settings, then click START</p>
                <p className="text-sm">Load STT and/or TTS models first using the sidebar</p>
              </div>
            )}
          </div>

          {/* Latency Stats */}
          {pipelineRunning && <LatencyMonitor stats={latencyStats} />}
        </main>

        {/* Log Panel */}
        <LogPanel logs={logs} />
      </div>
    </div>
  );
}
