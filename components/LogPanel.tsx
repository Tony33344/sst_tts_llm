"use client";

import React, { useRef, useEffect } from 'react';
import { LogEntry } from '@/lib/types';
import { Terminal } from 'lucide-react';
import { clsx } from 'clsx';

interface LogPanelProps {
  logs: LogEntry[];
}

const levelColor: Record<string, string> = {
  info: 'text-blue-400',
  success: 'text-green-400',
  error: 'text-red-400',
  warn: 'text-yellow-400',
};

export function LogPanel({ logs }: LogPanelProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  return (
    <div className="h-40 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-950 p-3 font-mono text-xs overflow-y-auto">
      <div className="flex items-center gap-2 mb-2 text-zinc-500">
        <Terminal className="w-3.5 h-3.5" />
        <span className="text-[10px] uppercase tracking-wider font-semibold">System Log</span>
        <span className="text-[10px] text-zinc-600 ml-auto">{logs.length} entries</span>
      </div>
      <div className="space-y-0.5">
        {logs.length === 0 && (
          <span className="text-zinc-600 italic">Waiting for engine activity...</span>
        )}
        {logs.map((entry, i) => (
          <div key={i} className={clsx('text-[11px] leading-relaxed', levelColor[entry.level] || 'text-zinc-400')}>
            <span className="text-zinc-600 mr-2">{entry.ts}</span>
            {entry.msg}
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
}
