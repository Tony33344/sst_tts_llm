"use client";

import React from 'react';
import { LatencyStats } from '@/lib/types';
import { Activity, Mic, Cpu, Volume2, Clock } from 'lucide-react';
import { clsx } from 'clsx';

interface LatencyMonitorProps {
  stats: LatencyStats;
}

export function LatencyMonitor({ stats }: LatencyMonitorProps) {
  const items = [
    { label: 'VAD', value: stats.vadTime, icon: Activity, color: 'text-yellow-500' },
    { label: 'STT', value: stats.sttTime, icon: Mic, color: 'text-blue-500' },
    { label: 'LLM', value: stats.llmTime, icon: Cpu, color: 'text-purple-500' },
    { label: 'TTS', value: stats.ttsTime, icon: Volume2, color: 'text-green-500' },
  ];

  return (
    <div className="w-full max-w-4xl mx-auto mt-8 p-4 bg-white/50 dark:bg-zinc-900/50 backdrop-blur-sm rounded-xl border border-zinc-200 dark:border-zinc-800 shadow-sm">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {items.map((item) => (
          <div key={item.label} className="flex flex-col items-center justify-center p-3 bg-white dark:bg-zinc-800 rounded-lg border border-zinc-100 dark:border-zinc-700/50">
            <div className="flex items-center gap-2 mb-1">
              <item.icon className={clsx("w-4 h-4", item.color)} />
              <span className="text-xs font-semibold text-zinc-500 uppercase">{item.label}</span>
            </div>
            <span className="text-xl font-mono font-bold">
              {item.value > 0 ? `${item.value}ms` : '-'}
            </span>
          </div>
        ))}
        
        <div className="flex flex-col items-center justify-center p-3 bg-zinc-100 dark:bg-zinc-800/50 rounded-lg border border-zinc-200 dark:border-zinc-700 col-span-2 md:col-span-1">
           <div className="flex items-center gap-2 mb-1">
              <Clock className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
              <span className="text-xs font-semibold text-zinc-500 uppercase">Total</span>
            </div>
            <span className="text-xl font-mono font-bold text-zinc-800 dark:text-zinc-200">
              {stats.totalTime > 0 ? `${stats.totalTime}ms` : '-'}
            </span>
        </div>
      </div>
    </div>
  );
}
