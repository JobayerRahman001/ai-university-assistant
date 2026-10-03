import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Plus, MessageSquare, Trash2, Pencil, Send, Sparkles, GraduationCap, Compass, BookOpen, UserRound } from 'lucide-react';
import { aiApi, coursesApi } from '../../api/endpoints.js';
import { streamChat } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Input, Modal, Spinner } from '../../components/ui.js';
import { cn } from '../../lib/utils.js';
import type { ChatMessageItem, ChatSource } from '../../types/index.js';

type Mode = 'general' | 'course' | 'study' | 'mine';

const MODES: Array<{ key: Mode; label: string; icon: typeof Compass; description: string }> = [
  { key: 'general', label: 'General', icon: Compass, description: 'University-wide academic questions' },
  { key: 'course', label: 'Course', icon: BookOpen, description: 'Grounded strictly in one course\'s materials' },
  { key: 'study', label: 'Study coach', icon: GraduationCap, description: 'Revision strategies and exam prep' },
  { key: 'mine', label: 'My Academics', icon: UserRound, description: 'Answers about YOUR courses, CGPA, deadlines — from your own data' },
];

export default function AssistantPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeId, setActiveId] = useState<string | null>(searchParams.get('c'));
  const [mode, setMode] = useState<Mode>('general');
  const [courseId, setCourseId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [sources, setSources] = useState<ChatSource[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [answerMode, setAnswerMode] = useState<string | null>(null);

  const conversations = useQuery({ queryKey: ['conversations'], queryFn: () => aiApi.conversations() });
  const courses = useQuery({ queryKey: ['courses', 'assistant'], queryFn: () => coursesApi.list({ scope: 'enrolled' }) });
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => aiApi.status() });

  const detail = useQuery({
    queryKey: ['conversation', activeId],
    queryFn: () => aiApi.messages(activeId!),
    enabled: !!activeId,
  });

  useEffect(() => {
    if (detail.data) {
      setMessages(detail.data.messages);
      if (detail.data.conversation.mode) setMode(detail.data.conversation.mode);
      if (detail.data.conversation.course_id) setCourseId(detail.data.conversation.course_id);
      const lastAssistant = [...detail.data.messages].reverse().find((m) => m.role === 'assistant');
      setSources(lastAssistant?.sources ?? []);
    }
  }, [detail.data]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const removeConversation = useMutation({
    mutationFn: (id: string) => aiApi.deleteConversation(id),
    onSuccess: (_res, id) => {
      if (activeId === id) setActiveId(null);
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Delete failed'),
  });

  const renameConversation = useMutation({
    mutationFn: (input: { id: string; title: string }) => aiApi.renameConversation(input.id, input.title),
    onSuccess: () => {
      setRenaming(null);
      void queryClient.invalidateQueries({ queryKey: ['conversations'] });
    },
  });

  const send = async () => {
    const message = input.trim();
    if (!message || streaming) return;
    if (mode === 'course' && !courseId && !activeId) {
      toast('error', 'Select a course for course mode');
      return;
    }
    setInput('');
    setStreaming(true);
    setSources([]);
    setMessages((m) => [
      ...m,
      { id: `tmp-u-${Date.now()}`, conversation_id: activeId ?? '', role: 'user', content: message, sources: null, created_at: new Date().toISOString() },
      { id: `tmp-a-${Date.now()}`, conversation_id: activeId ?? '', role: 'assistant', content: '', sources: null, created_at: new Date().toISOString() },
    ]);
    let assistantText = '';
    const assistantId = `tmp-a-${Date.now()}`;

    await streamChat(
      '/api/ai/chat/stream',
      { conversationId: activeId ?? undefined, mode, courseId: courseId || null, message },
      {
        onMeta: (meta) => {
          setActiveId(meta.conversationId);
          setAnswerMode(meta.answerMode);
          setSources((meta.sources as ChatSource[]) ?? []);
        },
        onDelta: (text) => {
          assistantText += text;
          setMessages((m) => m.map((x) => (x.id === assistantId ? { ...x, content: assistantText } : x)));
        },
        onDone: () => {
          void queryClient.invalidateQueries({ queryKey: ['conversations'] });
          void queryClient.invalidateQueries({ queryKey: ['conversation', activeId] });
        },
        onError: (msg) => {
          toast('error', msg);
          setMessages((m) => m.filter((x) => x.id !== assistantId));
        },
      },
    ).finally(() => setStreaming(false));
  };

  return (
    <div className="flex h-[calc(100vh-7.5rem)] gap-4">
      {/* Conversations sidebar */}
      <div className={cn('flex w-64 shrink-0 flex-col rounded-xl border border-slate-200 bg-white', 'max-lg:hidden')}>
        <div className="border-b border-slate-100 p-3">
          <Button
            size="sm"
            className="w-full"
            onClick={() => {
              setActiveId(null);
              setMessages([]);
              setSources([]);
              setAnswerMode(null);
            }}
          >
            <Plus className="h-4 w-4" /> New conversation
          </Button>
        </div>
        <div className="flex-1 space-y-0.5 overflow-y-auto scroll-thin p-2">
          {(conversations.data?.conversations ?? []).map((c) => (
            <div
              key={c.id}
              className={cn(
                'group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm',
                activeId === c.id ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-50',
              )}
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <button className="min-w-0 flex-1 truncate text-left" onClick={() => { setActiveId(c.id); setSearchParams({ c: c.id }); }}>
                {c.title}
              </button>
              <div className="hidden shrink-0 gap-0.5 group-hover:flex">
                <button className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600" title="Rename" onClick={() => setRenaming({ id: c.id, title: c.title })}>
                  <Pencil className="h-3 w-3" />
                </button>
                <button className="rounded p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600" title="Delete" onClick={() => removeConversation.mutate(c.id)}>
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
          {conversations.data?.conversations.length === 0 && <p className="px-2 py-6 text-center text-xs text-slate-400">No conversations yet.</p>}
        </div>
      </div>

      {/* Chat area */}
      <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white">
        {/* Mode bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="flex gap-1">
            {MODES.map((m) => (
              <button
                key={m.key}
                onClick={() => setMode(m.key)}
                title={m.description}
                className={cn(
                  'flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition',
                  mode === m.key ? 'bg-brand-600 text-white shadow-sm' : 'bg-slate-50 text-slate-600 hover:bg-slate-100',
                )}
              >
                <m.icon className="h-3.5 w-3.5" /> {m.label}
              </button>
            ))}
          </div>
          {mode === 'course' && (
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="">Select course…</option>
              {(courses.data?.courses ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
              ))}
            </select>
          )}
          <div className="ml-auto flex items-center gap-2">
            {status.data && (
              <Badge tone={status.data.llmConfigured ? 'green' : 'amber'}>
                {status.data.llmConfigured ? `LLM: ${status.data.chatModel}` : 'Offline mode — retrieval only'}
              </Badge>
            )}
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto scroll-thin p-5">
          {messages.length === 0 && (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-4 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 p-3 text-white shadow-lg">
                <Sparkles className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-bold text-slate-900">Your academic AI assistant</h2>
              <p className="mt-1 max-w-md text-sm text-slate-500">
                {mode === 'course'
                  ? 'Ask about the selected course — answers come from your uploaded lecture notes with citations.'
                  : mode === 'study'
                    ? 'Plan your revision, build memory strategies and prepare for exams.'
                    : mode === 'mine'
                      ? 'Ask about YOUR academic data — CGPA, credits, deadlines, attendance. Built from your own records.'
                      : 'Ask anything about your academic life — courses, deadlines, concepts.'}
              </p>
              <div className="mt-5 grid max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
                {(mode === 'course'
                  ? ['Explain lexical analysis according to my lecture notes', 'What topics does the midterm cover?']
                  : mode === 'study'
                    ? ['Help me plan revision for my compiler exam', 'How do I remember complex algorithms?']
                    : mode === 'mine'
                      ? ['What is my CGPA and how many credits have I completed?', 'What assignments are due this week?']
                      : ['How should I balance assignments and exam prep?', 'Explain the difference between NFA and DFA']
                ).map((s) => (
                  <button
                    key={s}
                    onClick={() => setInput(s)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs text-slate-600 transition hover:border-brand-300 hover:bg-brand-50/50"
                  >
                    “{s}”
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
              {m.role === 'assistant' && (
                <div className="mr-2.5 mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500 to-brand-700 text-white">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
              )}
              <div
                className={cn(
                  'max-w-[80%] rounded-2xl px-4 py-2.5',
                  m.role === 'user' ? 'bg-brand-600 text-white' : 'border border-slate-200 bg-slate-50/80 text-slate-800',
                )}
              >
                {m.role === 'assistant' ? (
                  <>
                    <ReactMarkdown remarkPlugins={[remarkGfm]} className="markdown-body">
                      {m.content || ''}
                    </ReactMarkdown>
                    {!m.content && streaming && <Spinner className="h-4 w-4" />}
                  </>
                ) : (
                  <p className="whitespace-pre-wrap text-sm">{m.content}</p>
                )}
              </div>
            </div>
          ))}

          {sources.length > 0 && (
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Sources used</p>
              <div className="flex flex-wrap gap-1.5">
                {sources.map((s, i) => (
                  <Badge key={`${s.documentId}-${i}`} tone="blue">
                    {s.courseCode ? `${s.courseCode} · ` : ''}
                    {s.documentTitle}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <div className="border-t border-slate-100 p-3">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={mode === 'course' ? 'Ask about the selected course…' : mode === 'mine' ? 'Ask about your academic data…' : 'Ask anything…'}
              disabled={streaming}
              className="h-10"
            />
            <Button type="submit" size="lg" loading={streaming} disabled={!input.trim()}>
              <Send className="h-4 w-4" />
            </Button>
          </form>
          {answerMode === 'extractive' && (
            <p className="mt-1.5 text-[11px] text-amber-600">
              ⚠️ No AI provider configured — responses quote your materials directly. Set AI_API_KEY on the server for generated answers.
            </p>
          )}
        </div>
      </div>

      <Modal open={!!renaming} onClose={() => setRenaming(null)} title="Rename conversation">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (renaming) renameConversation.mutate({ id: renaming.id, title: renaming.title });
          }}
        >
          <Input autoFocus value={renaming?.title ?? ''} onChange={(e) => setRenaming((r) => (r ? { ...r, title: e.target.value } : r))} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRenaming(null)}>Cancel</Button>
            <Button type="submit" loading={renameConversation.isPending}>Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
