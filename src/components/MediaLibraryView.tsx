import { useEffect, useState } from 'react';
import { Download, FileArchive, FileAudio, FileText, Film, Image as ImageIcon, Search } from 'lucide-react';
import { apiFetch } from '../utils/api';
import type { MediaFile } from '../shared/types';

export function MediaLibraryView() {
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [maxUploadMb, setMaxUploadMb] = useState(25);
  const [category, setCategory] = useState<'all' | 'image' | 'video' | 'audio' | 'document' | 'archive'>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    apiFetch<{ files: MediaFile[]; totalBytes: number; maxUploadMb: number }>(
      `/api/media?category=${category}&q=${encodeURIComponent(query)}`
    )
      .then((res) => {
        setFiles(res.files);
        setTotalBytes(res.totalBytes);
        setMaxUploadMb(res.maxUploadMb);
      })
      .finally(() => setLoading(false));
  }, [category, query]);

  return (
    <div className="flex-1 flex flex-col h-full bg-white dark:bg-[#0E131D]">
      <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Biblioteca Multimedia y Archivos</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Almacenamiento usado: <span className="font-mono">{(totalBytes / (1024 * 1024)).toFixed(2)} MB</span> · Límite por archivo:{' '}
            <span className="font-mono">{maxUploadMb} MB</span> · Protección activa contra ejecutables peligrosos.
          </p>
        </div>

        <div className="relative w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar archivo..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent"
          />
        </div>
      </header>

      <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1">
        {(
          [
            ['all', 'Todos'],
            ['image', 'Fotografías'],
            ['video', 'Videos'],
            ['audio', 'Audios'],
            ['document', 'Documentos'],
            ['archive', 'Comprimidos'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setCategory(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
              category === id ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="text-xs text-slate-500 py-8 text-center">Cargando biblioteca...</div>
        ) : files.length === 0 ? (
          <div className="text-xs text-slate-500 py-16 text-center">
            No se encontraron archivos en esta categoría. Los archivos compartidos en tus chats y comunidades aparecerán aquí.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {files.map((f) => (
              <div key={f.id} className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
                <div className="h-36 bg-slate-100 dark:bg-slate-900 flex items-center justify-center overflow-hidden">
                  {f.category === 'image' ? (
                    <img src={f.url} alt={f.originalName} className="w-full h-full object-cover" />
                  ) : f.category === 'video' ? (
                    <Film className="w-8 h-8 text-slate-400" />
                  ) : f.category === 'audio' ? (
                    <FileAudio className="w-8 h-8 text-slate-400" />
                  ) : f.category === 'archive' ? (
                    <FileArchive className="w-8 h-8 text-amber-500" />
                  ) : f.category === 'document' ? (
                    <FileText className="w-8 h-8 text-sky-500" />
                  ) : (
                    <ImageIcon className="w-8 h-8 text-slate-400" />
                  )}
                </div>
                <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold truncate" title={f.originalName}>{f.originalName}</div>
                    <div className="text-[11px] text-slate-500">
                      {f.uploaderName || 'Usuario'} · <span className="font-mono">{Math.max(1, Math.round(f.sizeBytes / 1024))} KB</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                    <span className="font-mono text-slate-400">{new Date(f.createdAt).toLocaleDateString('es-ES')}</span>
                    <a href={f.url} download={f.originalName} className="inline-flex items-center gap-1 text-emerald-500 hover:underline">
                      <Download className="w-3.5 h-3.5" /> Descargar
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
