import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import {
  ArrowUpRight, CalendarCheck, CircleHelp, Landmark, Loader2, MessageCircle, PenLine,
  RotateCcw, Send, Sparkles, Wrench, X,
} from 'lucide-react';

import api from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import Answer from './Answer';

const starters = [
  ['services', Wrench], ['campus', Landmark], ['report', PenLine],
  ['general', Landmark], ['bookings', CalendarCheck], ['support', CircleHelp],
];
const choices = {
  SERVICES: ['book', 'provider'], CAMPUS: ['services', 'report'], PROVIDER: ['fees', 'bookings'],
  GENERAL: ['escalation', 'explore'], ESCALATION: ['general', 'support'],
  REPORT: ['explore', 'support'], EXPLORE: ['report', 'support'], SUPPORT: ['outreach', 'report'],
  MY_BOOKINGS: ['cancel', 'book'], MY_REPORTS: ['support', 'explore'],
};

export default function Assistant({ open, onClose }) {
  const { t, i18n } = useTranslation();
  const { key } = useLocation();
  const dialog = useRef(null);
  const input = useRef(null);
  const history = useRef(null);
  const pending = useRef(null);
  const heading = useId();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [useAI, setUseAI] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const context = messages.at(-1)?.answer?.context;
  const suggestionLanguage = messages.at(-1)?.language;
  const prompt = key => t('chat.ask.' + key, { lng: suggestionLanguage || i18n.language });
  const lastKey = useRef(key);

  useEffect(() => {
    if (!open) return;
    const node = dialog.current;
    const previous = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = 'hidden';
    if (window.matchMedia('(pointer:fine)').matches) input.current.focus();
    return () => { node.close(); document.body.style.overflow = previous; };
  }, [open]);
  useEffect(() => {
    if (lastKey.current !== key && open) onClose();
    lastKey.current = key;
  }, [key, open, onClose]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (!open || !history.current) return;
    const log = history.current;
    const reply = [...log.querySelectorAll('[data-turn]')].at(-1);
    log.scrollTop = waiting || error ? log.scrollHeight : reply ? reply.offsetTop - 12 : 0;
  }, [open, messages, waiting, error]);

  function reset() {
    pending.current?.abort();
    pending.current = null;
    setMessages([]);
    setText('');
    setError('');
    setWaiting(false);
    input.current?.focus();
  }

  async function ask(value, fromButton = false) {
    const message = value.trim();
    if (!message || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setWaiting(true);
    setError('');
    setMessages(prev => [...prev.slice(-19), { message }]);
    setText('');
    const language = i18n.language.startsWith('hi') || /[\u0900-\u097f]/u.test(message) ? 'hi' : 'en';
    try {
      const { data } = await api.post('/assistant/chat', {
        message, language, context, useAI: useAI && !fromButton,
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setMessages(prev => [...prev.slice(0, -1), {
        message: data.kind === 'PRIVATE' ? t('chat.hidden') : message, answer: data, language,
      }]);
    } catch (err) {
      if (controller.signal.aborted) return;
      setMessages(prev => prev.slice(0, -1));
      setText(message);
      setError(getErrorMessage(err, t));
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setWaiting(false);
      }
    }
  }

  if (!open) return null;
  return createPortal(
    <dialog ref={dialog} aria-labelledby={heading} onCancel={event => { event.preventDefault(); onClose(); }}
      onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-[#f9f9f4] text-foreground shadow-2xl backdrop:bg-[#0e2c25]/35 sm:bottom-6 sm:left-auto sm:right-6 sm:top-auto sm:h-[min(720px,calc(100dvh-3rem))] sm:w-[438px] sm:rounded-3xl">
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-3 bg-primary px-4 pb-4 pt-[max(1rem,env(safe-area-inset-top))] text-white">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 text-[#ffd889]"><MessageCircle size={24} /></span>
          <div className="min-w-0 flex-1">
            <h2 id={heading} className="font-display text-xl font-semibold">{t('chat.title')}</h2>
            <p className="text-xs text-white/80">{t('chat.subtitle')}</p>
          </div>
          {(messages.length > 0 || text) && <button type="button" aria-label={t('chat.reset')} title={t('chat.reset')} className="rounded-full p-2 hover:bg-white/15" onClick={reset}><RotateCcw size={18} /></button>}
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="rounded-full p-2 hover:bg-white/15"><X size={21} /></button>
        </header>
        <div ref={history} className="relative flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5" role="log" aria-live="polite" aria-label={t('chat.history')}>
          {!messages.length && (
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-2xl font-semibold tracking-tight">{t('chat.greeting')}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{t('chat.intro')}</p>
              </div>
              <div className="grid gap-2">
                {starters.map(([name, Icon]) => (
                  <button key={name} type="button" onClick={() => ask(prompt(name), true)}
                    className="flex items-center gap-3 rounded-2xl border border-border/80 bg-white p-3 text-left text-sm font-semibold transition hover:border-primary/40 hover:bg-secondary">
                    <span className="rounded-xl bg-secondary p-2 text-primary"><Icon size={17} /></span>
                    <span className="flex-1">{prompt(name)}</span><ArrowUpRight size={16} className="text-muted-foreground" />
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((turn, index) => (
            <div data-turn key={index} className="space-y-3 text-sm leading-relaxed">
              <p className="ml-auto w-fit max-w-[87%] whitespace-pre-line rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-white">{turn.message}</p>
              {turn.answer && <Answer data={turn.answer} language={turn.language} onClose={onClose} />}
            </div>
          ))}
          {waiting && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="animate-spin" size={17} />{t('chat.waiting')}</p>}
          {error && <p className="inline-notice" role="alert">{error}</p>}
          {!waiting && messages.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {(choices[context?.topic] || ['services', 'report']).map(name => (
                <button key={name} type="button" className="rounded-full border border-primary/25 bg-white px-3 py-2 text-xs font-semibold text-primary hover:bg-secondary" onClick={() => ask(prompt(name), true)}>
                  {prompt(name)}
                </button>
              ))}
            </div>
          )}
        </div>
        <form className="border-t bg-white px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3" onSubmit={event => { event.preventDefault(); ask(text); }}>
          <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <button type="button" className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1.5 text-xs font-semibold text-primary" aria-pressed={useAI} onClick={() => setUseAI(prev => !prev)}>
              <Sparkles size={14} />{t(useAI ? 'chat.aiOn' : 'chat.aiOff')}
            </button>
            <p className="min-w-[175px] flex-1 text-[11px] leading-4 text-muted-foreground">{t(useAI ? 'chat.aiNote' : 'chat.localNote')}</p>
          </div>
          <div className="flex items-end gap-2 rounded-2xl border bg-background p-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
            <textarea ref={input} rows={2} maxLength={600} value={text} onChange={e => setText(e.target.value)}
              placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(text);
                }
              }}
              className="min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-base leading-5 focus-visible:ring-0 focus-visible:ring-offset-0 sm:text-sm" />
            <button type="submit" disabled={waiting || !text.trim()} aria-label={t('chat.send')}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary text-white disabled:bg-muted disabled:text-muted-foreground">
              <Send size={18} />
            </button>
          </div>
        </form>
      </div>
    </dialog>, document.body,
  );
}
