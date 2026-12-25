import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, Loader2, Lock } from 'lucide-react';
import { Page, PageHeader } from './ui/PageKit';
import { noticeDialog } from './ui/Dialogs';
import { x } from '../api/addons';
import { inputCls, ghostBtn, Skel } from './ui/AddonBits';

interface Msg { id: string; sender: 'user' | 'admin'; text: string; createdAt: number }

export const SupportChatView: React.FC = () => {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [status, setStatus] = useState<'open' | 'closed'>('open');
  const [text, setText] = useState(''); const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null); const last = useRef(0);
  const load = useCallback(() => x.get<{ messages: Msg[]; status: 'open' | 'closed' }>('/api/support/live').then(r => { setMsgs(r.messages); setStatus(r.status); }).catch(() => setMsgs(m => m || [])), []);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (msgs && msgs.length !== last.current) { last.current = msgs.length; end.current?.scrollIntoView({ behavior: 'smooth' }); } }, [msgs]);
  const send = async () => {
    const t = text.trim(); if (!t || sending) return;
    setSending(true);
    try { const r = await x.post<{ message: Msg }>('/api/support/live', { text: t }); setMsgs(m => [...(m || []), r.message]); setText(''); }
    catch (e: any) { await noticeDialog({ title: 'Message not sent', message: e.message, tone: 'danger' }); load(); }
    finally { setSending(false); }
  };
  const setSt = async (s: 'open' | 'closed') => { try { await x.post('/api/support/live/status', { status: s }); setStatus(s); } catch (e: any) { await noticeDialog({ title: 'Could not update', message: e.message, tone: 'danger' }); } };
  return (
    <Page narrow>
      <PageHeader icon={MessageCircle} title="Live support" subtitle="Chat with our team. We reply here and notify you." />
      <div className="rounded-2xl bg-slate-900 border border-slate-800 flex flex-col h-[70vh] min-h-[420px]">
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {msgs === null ? <Skel h="h-32" /> : msgs.length === 0 ? <p className="text-center text-xs text-slate-500 py-10">Say hello and tell us how we can help. Include your order number if it is about an order.</p> : msgs.map(m => (
            <div key={m.id} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${m.sender === 'user' ? 'bg-emerald-500 text-white rounded-br-md' : 'bg-slate-950 border border-slate-800 text-slate-100 rounded-bl-md'}`}>{m.text}<div className={`text-[10px] mt-1 ${m.sender === 'user' ? 'text-emerald-100' : 'text-slate-500'}`}>{new Date(m.createdAt).toLocaleString([], { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</div></div></div>))}
          <div ref={end} />
        </div>
        {status === 'closed' ? (
          <div className="p-3 border-t border-slate-800 flex items-center justify-between gap-3"><span className="text-xs text-slate-400 inline-flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> This conversation is closed.</span><button onClick={() => setSt('open')} className={ghostBtn}>Reopen</button></div>
        ) : (
          <div className="p-3 border-t border-slate-800 space-y-2">
            <div className="flex gap-2"><input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} maxLength={2000} placeholder="Type your message" className={inputCls} /><button onClick={send} disabled={sending || !text.trim()} aria-label="Send" className="px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white shrink-0">{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}</button></div>
            {(msgs?.length || 0) > 0 && <button onClick={() => setSt('closed')} className="text-[11px] text-slate-500 hover:text-slate-300 font-bold">Close this conversation</button>}
          </div>
        )}
      </div>
    </Page>
  );
};
