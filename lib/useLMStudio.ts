import { useState, useCallback } from 'react';

interface LMStudioModel {
  id: string;
}

interface UseLMStudioReturn {
  models: LMStudioModel[];
  connected: boolean;
  loading: boolean;
  error: string | null;
  fetchModels: (endpoint: string) => Promise<LMStudioModel[]>;
  testConnection: (endpoint: string) => Promise<boolean>;
}

export function useLMStudio(): UseLMStudioReturn {
  const [models, setModels] = useState<LMStudioModel[]>([]);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchModels = useCallback(async (endpoint: string): Promise<LMStudioModel[]> => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/lmstudio-proxy?endpoint=${encodeURIComponent(endpoint)}&path=/v1/models`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const list: LMStudioModel[] = (json.data || []).map((m: any) => ({ id: m.id }));
      setModels(list);
      setConnected(true);
      return list;
    } catch (e: any) {
      setError(e.message);
      setConnected(false);
      setModels([]);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const testConnection = useCallback(async (endpoint: string): Promise<boolean> => {
    const result = await fetchModels(endpoint);
    return result.length > 0;
  }, [fetchModels]);

  return { models, connected, loading, error, fetchModels, testConnection };
}
