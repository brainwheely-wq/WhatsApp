import { useEffect, useState } from 'react';
import { Bell, Bookmark, Check, Plus, StickyNote, Trash2 } from 'lucide-react';
import { apiFetch, uploadMediaFile } from '../utils/api';
import type { AutoReplyRule, CustomSticker, Message, PersonalNote } from '../shared/types';

export function NotesAndSavedView({
  stickers,
  onStickersChanged,
}: {
  stickers: CustomSticker[];
  onStickersChanged: () => void;
}) {
  const [tab, setTab] = useState<'notes' | 'saved' | 'stickers' | 'autoreplies'>('notes');
  const [notes, setNotes] = useState<PersonalNote[]>([]);
  const [savedMessages, setSavedMessages] = useState<Message[]>([]);
  const [autoReplies, setAutoReplies] = useState<AutoReplyRule[]>([]);

  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [noteReminder, setNoteReminder] = useState('');

  const [stickerName, setStickerName] = useState('');
  const [triggerKeyword, setTriggerKeyword] = useState('');
  const [responseText, setResponseText] = useState('');

  useEffect(() => {
    apiFetch<{ notes: PersonalNote[] }>('/api/users/me/notes').then((r) => setNotes(r.notes));
    apiFetch<{ messages: Message[] }>('/api/messages/saved/list').then((r) => setSavedMessages(r.messages));
    apiFetch<{ rules: AutoReplyRule[] }>('/api/users/me/auto-replies').then((r) => setAutoReplies(r.rules));
  }, []);

  async function addNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteTitle.trim()) return;
    const res = await apiFetch<{ note: PersonalNote }>('/api/users/me/notes', {
      method: 'POST',
      body: JSON.stringify({ title: noteTitle, content: noteContent, reminderAt: noteReminder || null }),
    });
    setNotes((prev) => [res.note, ...prev]);
    setNoteTitle('');
    setNoteContent('');
    setNoteReminder('');
  }

  async function toggleNote(note: PersonalNote) {
    await apiFetch(`/api/users/me/notes/${note.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed: !note.completed }),
    });
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, completed: !n.completed } : n)));
  }

  async function deleteNote(id: string) {
    await apiFetch(`/api/users/me/notes/${id}`, { method: 'DELETE' });
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }

  async function uploadSticker(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const uploaded = await uploadMediaFile(file, file.name, 'sticker', 'me');
    await apiFetch('/api/users/me/stickers', {
      method: 'POST',
      body: JSON.stringify({ name: stickerName || file.name, imageUrl: uploaded.url }),
    });
    setStickerName('');
    onStickersChanged();
    e.target.value = '';
  }

  async function deleteSticker(id: string) {
    await apiFetch(`/api/users/me/stickers/${id}`, { method: 'DELETE' });
    onStickersChanged();
  }

  async function addAutoReply(e: React.FormEvent) {
    e.preventDefault();
    if (!triggerKeyword.trim() || !responseText.trim()) return;
    const res = await apiFetch<{ rule: AutoReplyRule }>('/api/users/me/auto-replies', {
      method: 'POST',
      body: JSON.stringify({ triggerKeyword, responseText }),
    });
    setAutoReplies((prev) => [res.rule, ...prev]);
    setTriggerKeyword('');
    setResponseText('');
  }

  async function deleteAutoReply(id: string) {
    await apiFetch(`/api/users/me/auto-replies/${id}`, { method: 'DELETE' });
    setAutoReplies((prev) => prev.filter((r) => r.id !== id));
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-white dark:bg-[#0E131D]">
      <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="font-display text-lg font-semibold">Notas, Guardados y Productividad</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Organiza recordatorios personales, mensajes guardados, stickers propios y respuestas automáticas.
        </p>
      </header>

      <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1">
        {(
          [
            ['notes', 'Notas y Recordatorios'],
            ['saved', 'Mensajes Guardados'],
            ['stickers', 'Stickers Propios'],
            ['autoreplies', 'Respuestas Automáticas'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
              tab === id ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        {tab === 'notes' && (
          <div className="max-w-3xl space-y-5">
            <form onSubmit={addNote} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} placeholder="Título de nota o recordatorio" className="px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
                <input type="datetime-local" value={noteReminder} onChange={(e) => setNoteReminder(e.target.value)} className="px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
              </div>
              <textarea rows={2} value={noteContent} onChange={(e) => setNoteContent(e.target.value)} placeholder="Detalles..." className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
              <button type="submit" className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white inline-flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Guardar nota
              </button>
            </form>

            <div className="space-y-2">
              {notes.map((n) => (
                <div key={n.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => toggleNote(n)}
                      className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center ${n.completed ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-500'}`}
                    >
                      {n.completed && <Check className="w-3 h-3" />}
                    </button>
                    <div>
                      <div className={`text-sm font-semibold ${n.completed ? 'line-through text-slate-400' : ''}`}>
                        <StickyNote className="w-3.5 h-3.5 inline mr-1.5 text-emerald-500" />
                        {n.title}
                      </div>
                      {n.content && <p className="text-xs text-slate-400 mt-0.5">{n.content}</p>}
                      {n.reminderAt && (
                        <div className="text-[11px] text-amber-500 flex items-center gap-1 mt-1">
                          <Bell className="w-3 h-3" /> {new Date(n.reminderAt).toLocaleString('es-ES')}
                        </div>
                      )}
                    </div>
                  </div>
                  <button type="button" onClick={() => deleteNote(n.id)} className="text-rose-500 p-1">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'saved' && (
          <div className="max-w-3xl space-y-2">
            {savedMessages.length === 0 ? (
              <div className="text-xs text-slate-500 py-10 text-center">No tienes mensajes guardados todavía.</div>
            ) : (
              savedMessages.map((m) => (
                <div key={m.id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between text-slate-400">
                    <span className="font-semibold text-emerald-500 flex items-center gap-1"><Bookmark className="w-3 h-3" /> {m.sender?.displayName}</span>
                    <span className="font-mono">{new Date(m.createdAt).toLocaleString('es-ES')}</span>
                  </div>
                  <div className="text-sm">{m.content}</div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'stickers' && (
          <div className="max-w-2xl space-y-4">
            <div className="flex flex-wrap gap-2 items-center">
              <input value={stickerName} onChange={(e) => setStickerName(e.target.value)} placeholder="Nombre del sticker" className="px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
              <label className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white cursor-pointer">
                Subir imagen de sticker
                <input type="file" accept="image/png,image/webp,image/jpeg" className="hidden" onChange={uploadSticker} />
              </label>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
              {stickers.map((s) => (
                <div key={s.id} className="p-2 rounded-xl border border-slate-800 flex flex-col items-center gap-1.5 text-xs">
                  <img src={s.imageUrl} alt={s.name} className="w-16 h-16 object-contain" />
                  <span className="truncate w-full text-center">{s.name}</span>
                  <button type="button" onClick={() => deleteSticker(s.id)} className="text-rose-500 text-[11px]">Eliminar</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'autoreplies' && (
          <div className="max-w-2xl space-y-4">
            <form onSubmit={addAutoReply} className="p-4 rounded-xl border border-slate-800 space-y-3">
              <input value={triggerKeyword} onChange={(e) => setTriggerKeyword(e.target.value)} placeholder="Palabra clave en chat privado (ej. horario)" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
              <input value={responseText} onChange={(e) => setResponseText(e.target.value)} placeholder="Respuesta automática que se enviará..." className="w-full px-3 py-2 text-xs rounded-lg border border-slate-700 bg-transparent" />
              <button type="submit" className="px-4 py-2 text-xs rounded-lg bg-emerald-600 text-white">Agregar regla automática</button>
            </form>
            <div className="space-y-2">
              {autoReplies.map((r) => (
                <div key={r.id} className="p-3 rounded-xl border border-slate-800 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">Si contiene: “{r.triggerKeyword}”</div>
                    <div className="text-slate-400">Responder: {r.responseText}</div>
                  </div>
                  <button type="button" onClick={() => deleteAutoReply(r.id)} className="text-rose-500 p-1"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
