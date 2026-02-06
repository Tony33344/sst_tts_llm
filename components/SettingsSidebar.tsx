"use client";

import React, { useState } from 'react';
import {
  Settings, Mic, Volume2, Cpu, Key, ChevronLeft, Play, Loader2, CheckCircle2,
  XCircle, AlertTriangle, Wifi, WifiOff, Sliders,
} from 'lucide-react';
import {
  AppSettings, STTModel, TTSModel, TTSVoice, TTSPreset, GroqModel, LLMProvider,
  PipelineMode, EngineStatus, DeviceType, STT_MODEL_INFO, TTS_MODEL_INFO, TTS_PRESETS,
} from '@/lib/types';
import { useLMStudio } from '@/lib/useLMStudio';
import { clsx } from 'clsx';

interface SettingsSidebarProps {
  settings: AppSettings;
  onSettingsChange: (s: AppSettings) => void;
  isOpen: boolean;
  setIsOpen: (v: boolean) => void;
  sttStatus: EngineStatus;
  ttsStatus: EngineStatus;
  onLoadSTT: () => void;
  onLoadTTS: () => void;
  onTestSTT: () => void;
  onTestSTTWithMic: () => void;
  onTestTTS: (text?: string) => void;
  onStart: () => void;
  pipelineRunning: boolean;
}

const sel = "w-full p-2 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-sm focus:ring-2 focus:ring-blue-500 outline-none";
const inp = sel;
const btn = "px-3 py-1.5 rounded-md text-xs font-medium transition-colors";
const btnPrimary = `${btn} bg-blue-600 hover:bg-blue-700 text-white`;
const btnSecondary = `${btn} bg-zinc-200 dark:bg-zinc-700 hover:bg-zinc-300 dark:hover:bg-zinc-600 text-zinc-800 dark:text-zinc-200`;
const sectionTitle = "text-[11px] font-semibold text-zinc-500 uppercase tracking-wider flex items-center gap-2 mb-3";

function StatusDot({ status }: { status: EngineStatus }) {
  if (status === 'ready') return <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />;
  if (status === 'loading') return <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />;
  if (status === 'error') return <XCircle className="w-3.5 h-3.5 text-red-500" />;
  return <div className="w-3 h-3 rounded-full border-2 border-zinc-400" />;
}

export function SettingsSidebar({
  settings, onSettingsChange, isOpen, setIsOpen,
  sttStatus, ttsStatus, onLoadSTT, onLoadTTS, onTestSTT, onTestSTTWithMic, onTestTTS,
  onStart, pipelineRunning,
}: SettingsSidebarProps) {
  const lmStudio = useLMStudio();
  const [ttsPreviewText, setTtsPreviewText] = useState('Hello, this is a voice preview test.');

  const set = (section: keyof AppSettings, patch: Record<string, any>) => {
    const current = settings[section];
    onSettingsChange({ ...settings, [section]: { ...(current as any), ...patch } });
  };

  const isSupertonic = settings.tts.model.startsWith('supertonic');

  const handleFetchModels = async () => {
    const models = await lmStudio.fetchModels(settings.llm.lmStudioEndpoint);
    if (models.length > 0 && !settings.llm.lmStudioModel) {
      set('llm', { lmStudioModel: models[0].id });
    }
  };

  return (
    <div className={clsx(
      "fixed left-0 top-0 h-full bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 transition-all duration-300 z-20 overflow-hidden",
      isOpen ? "w-[340px]" : "w-0"
    )}>
      <div className="p-4 h-full flex flex-col w-[340px] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Settings className="w-4 h-4" /> Settings
          </h2>
          <button onClick={() => setIsOpen(false)} className="p-1 hover:bg-zinc-100 dark:hover:bg-zinc-800 rounded-md">
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        {/* ═══ STT ═══ */}
        <section className="mb-5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
          <h3 className={sectionTitle}><Mic className="w-3.5 h-3.5" /> Speech to Text <StatusDot status={sttStatus} /></h3>
          <div className="space-y-2">
            <div className="flex gap-2">
              <select value={settings.stt.model} onChange={e => set('stt', { model: e.target.value as STTModel })} className={clsx(sel, 'flex-1')}>
                {(Object.keys(STT_MODEL_INFO) as STTModel[]).map(k => (
                  <option key={k} value={k}>{STT_MODEL_INFO[k].label} ({STT_MODEL_INFO[k].size})</option>
                ))}
              </select>
              <select value={settings.stt.device} onChange={e => set('stt', { device: e.target.value as DeviceType })} className={clsx(sel, 'w-20')}>
                <option value="cpu">CPU</option>
                <option value="gpu">GPU</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button onClick={onLoadSTT} disabled={sttStatus === 'loading'} className={btnPrimary}>
                {sttStatus === 'loading' ? 'Loading...' : 'Load STT'}
              </button>
              <button onClick={onTestSTT} disabled={sttStatus !== 'ready'} className={btnSecondary}>Test (JFK)</button>
              <button onClick={onTestSTTWithMic} disabled={sttStatus !== 'ready'} className={btnSecondary}>
                <Mic className="w-3 h-3 inline mr-1" />Test Mic
              </button>
            </div>
          </div>
        </section>

        {/* ═══ TTS ═══ */}
        <section className="mb-5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
          <h3 className={sectionTitle}><Volume2 className="w-3.5 h-3.5" /> Text to Speech <StatusDot status={ttsStatus} /></h3>
          <div className="space-y-2">
            <div className="flex gap-2">
              <select value={settings.tts.model} onChange={e => set('tts', { model: e.target.value as TTSModel })} className={clsx(sel, 'flex-1')}>
                {(Object.keys(TTS_MODEL_INFO) as TTSModel[]).map(k => (
                  <option key={k} value={k}>{TTS_MODEL_INFO[k].label}</option>
                ))}
              </select>
              <select value={settings.tts.device} onChange={e => set('tts', { device: e.target.value as DeviceType })} className={clsx(sel, 'w-20')}>
                <option value="cpu">CPU</option>
                <option value="gpu">GPU</option>
              </select>
            </div>

            {/* Supertonic-specific options */}
            {isSupertonic && (
              <div className="space-y-2 p-2 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <div className="flex gap-2 items-center">
                  <label className="text-xs font-medium w-14">Quality</label>
                  <select value={settings.tts.preset} onChange={e => {
                    const p = e.target.value as TTSPreset;
                    if (p !== 'custom') {
                      const v = TTS_PRESETS[p as keyof typeof TTS_PRESETS];
                      set('tts', { preset: p, steps: v.steps, speed: v.speed });
                    } else {
                      set('tts', { preset: p });
                    }
                  }} className={clsx(sel, 'flex-1')}>
                    <option value="fast">Fast (2 steps)</option>
                    <option value="balanced">Balanced (5 steps)</option>
                    <option value="quality">Quality (15 steps)</option>
                    <option value="ultra">Ultra (50 steps)</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
                <div className="flex gap-2 items-center">
                  <label className="text-xs font-medium w-14">Steps</label>
                  <input type="range" min={1} max={50} value={settings.tts.steps}
                    onChange={e => set('tts', { steps: Number(e.target.value), preset: 'custom' })}
                    className="flex-1" />
                  <span className="text-xs font-mono w-6 text-right">{settings.tts.steps}</span>
                </div>
                <div className="flex gap-2 items-center">
                  <label className="text-xs font-medium w-14">Speed</label>
                  <input type="range" min={50} max={150} value={Math.round(settings.tts.speed * 100)}
                    onChange={e => set('tts', { speed: Number(e.target.value) / 100, preset: 'custom' })}
                    className="flex-1" />
                  <span className="text-xs font-mono w-8 text-right">{settings.tts.speed.toFixed(2)}</span>
                </div>
                <div className="flex gap-2 items-center">
                  <label className="text-xs font-medium w-14">Voice</label>
                  <div className="flex gap-1 flex-1">
                    {(['M1', 'F1', 'M2', 'F2'] as TTSVoice[]).map(v => (
                      <button key={v} onClick={() => set('tts', { voice: v })}
                        className={clsx(btn, 'flex-1',
                          settings.tts.voice === v
                            ? 'bg-blue-600 text-white'
                            : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300'
                        )}>{v}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Streaming TTS */}
            <div className="flex gap-2 items-center">
              <label className="text-xs font-medium flex-1">Chunked streaming</label>
              <input type="checkbox" checked={settings.tts.streamingEnabled}
                onChange={e => set('tts', { streamingEnabled: e.target.checked })}
                className="rounded" />
            </div>
            {settings.tts.streamingEnabled && (
              <div className="flex gap-2 items-center">
                <label className="text-xs font-medium w-24">Words/chunk</label>
                <input type="range" min={10} max={100} value={settings.tts.wordsPerChunk}
                  onChange={e => set('tts', { wordsPerChunk: Number(e.target.value) })}
                  className="flex-1" />
                <span className="text-xs font-mono w-6 text-right">{settings.tts.wordsPerChunk}</span>
              </div>
            )}

            <div className="flex gap-2">
              <button onClick={onLoadTTS} disabled={ttsStatus === 'loading'} className={btnPrimary}>
                {ttsStatus === 'loading' ? 'Loading...' : 'Load TTS'}
              </button>
              <button onClick={() => onTestTTS(ttsPreviewText)} disabled={ttsStatus !== 'ready'} className={btnSecondary}>
                <Play className="w-3 h-3 inline mr-1" />Preview
              </button>
            </div>
            <input value={ttsPreviewText} onChange={e => setTtsPreviewText(e.target.value)}
              placeholder="Preview text..." className={clsx(inp, 'text-xs')} />
          </div>
        </section>

        {/* ═══ LLM ═══ */}
        <section className="mb-5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
          <h3 className={sectionTitle}><Cpu className="w-3.5 h-3.5" /> Language Model</h3>
          <div className="space-y-2">
            <select value={settings.llm.provider} onChange={e => set('llm', { provider: e.target.value as LLMProvider })} className={sel}>
              <option value="lmstudio">LM Studio (local)</option>
              <option value="groq">Groq (cloud)</option>
            </select>

            {settings.llm.provider === 'lmstudio' ? (
              <div className="space-y-2 p-2 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <label className="text-xs font-medium">Endpoint</label>
                <input value={settings.llm.lmStudioEndpoint}
                  onChange={e => set('llm', { lmStudioEndpoint: e.target.value })}
                  placeholder="http://10.2.0.2:1234" className={inp} />
                <div className="flex gap-2 items-center">
                  <button onClick={handleFetchModels} disabled={lmStudio.loading} className={btnSecondary}>
                    {lmStudio.loading ? 'Connecting...' : 'Test Connection'}
                  </button>
                  {lmStudio.connected ? (
                    <span className="text-xs text-green-500 flex items-center gap-1"><Wifi className="w-3 h-3" /> Connected</span>
                  ) : lmStudio.error ? (
                    <span className="text-xs text-red-500 flex items-center gap-1"><WifiOff className="w-3 h-3" /> {lmStudio.error}</span>
                  ) : null}
                </div>
                {lmStudio.models.length > 0 && (
                  <div>
                    <label className="text-xs font-medium">Model</label>
                    <select value={settings.llm.lmStudioModel}
                      onChange={e => set('llm', { lmStudioModel: e.target.value })} className={sel}>
                      {lmStudio.models.map(m => <option key={m.id} value={m.id}>{m.id}</option>)}
                    </select>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2 p-2 rounded-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                <label className="text-xs font-medium">API Key</label>
                <div className="relative">
                  <input type="password" value={settings.llm.groqApiKey}
                    onChange={e => set('llm', { groqApiKey: e.target.value })}
                    placeholder="gsk_..." className={clsx(inp, 'pl-8')} />
                  <Key className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-400" />
                </div>
                <label className="text-xs font-medium">Model</label>
                <select value={settings.llm.groqModel} onChange={e => set('llm', { groqModel: e.target.value as GroqModel })} className={sel}>
                  <option value="llama-3-8b-8192">LLaMA 3 8B</option>
                  <option value="mixtral-8x7b-32768">Mixtral 8x7B</option>
                  <option value="gemma-7b-it">Gemma 7B IT</option>
                </select>
              </div>
            )}
          </div>
        </section>

        {/* ═══ Pipeline Mode ═══ */}
        <section className="mb-5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950">
          <h3 className={sectionTitle}><Sliders className="w-3.5 h-3.5" /> Pipeline Mode</h3>
          <div className="space-y-2">
            <div className="flex gap-1">
              {([['stt-only', 'STT only'], ['tts-only', 'TTS only'], ['full', 'Full Pipeline']] as [PipelineMode, string][]).map(([mode, label]) => (
                <button key={mode} onClick={() => onSettingsChange({ ...settings, pipelineMode: mode })}
                  className={clsx(btn, 'flex-1 text-[11px]',
                    settings.pipelineMode === mode
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300'
                  )}>{label}</button>
              ))}
            </div>

            {settings.pipelineMode !== 'tts-only' && (
              <div className="flex gap-2 items-center">
                <label className="text-xs font-medium flex-1">VAD (auto-detect speech)</label>
                <input type="checkbox" checked={settings.vad.enabled}
                  onChange={e => set('vad', { enabled: e.target.checked })} className="rounded" />
              </div>
            )}
            {settings.vad.enabled && settings.pipelineMode !== 'tts-only' && (
              <div className="flex gap-2 items-center">
                <label className="text-xs font-medium w-24">Silence (ms)</label>
                <input type="range" min={200} max={2000} step={100} value={settings.vad.silenceMs}
                  onChange={e => set('vad', { silenceMs: Number(e.target.value) })}
                  className="flex-1" />
                <span className="text-xs font-mono w-10 text-right">{settings.vad.silenceMs}</span>
              </div>
            )}

            <button onClick={onStart} disabled={pipelineRunning}
              className={clsx('w-full py-2.5 rounded-lg font-bold text-sm transition-colors',
                pipelineRunning
                  ? 'bg-red-500 hover:bg-red-600 text-white'
                  : 'bg-green-600 hover:bg-green-700 text-white'
              )}>
              {pipelineRunning ? '■ STOP' : '▶ START'}
            </button>
          </div>
        </section>

        <div className="mt-auto pt-4 border-t border-zinc-200 dark:border-zinc-800 text-[10px] text-zinc-500 text-center">
          Voice Sandbox v2.0
        </div>
      </div>
    </div>
  );
}
