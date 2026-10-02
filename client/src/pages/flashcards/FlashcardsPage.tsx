import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, Sparkles, ArrowLeft, ArrowRight, RotateCcw, ThumbsDown, GraduationCap, Trash2 } from 'lucide-react';
import { aiApi, coursesApi } from '../../api/endpoints.js';
import { useToast } from '../../context/ToastContext.js';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, ProgressBar, Select, Skeleton } from '../../components/ui.js';
import { cn } from '../../lib/utils.js';
import type { Flashcard } from '../../types/index.js';

export default function FlashcardsPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [genOpen, setGenOpen] = useState(false);
  const [form, setForm] = useState({ courseId: '', topic: '', count: 10 });
  const courses = useQuery({ queryKey: ['courses', 'flashcards'], queryFn: () => coursesApi.list({ scope: 'enrolled' }) });

  const { data, isLoading } = useQuery({ queryKey: ['flashcards'], queryFn: () => aiApi.flashcards() });

  const generate = useMutation({
    mutationFn: () =>
      aiApi.generateFlashcards({
        courseId: form.courseId || null,
        topic: form.topic || null,
        count: Number(form.count),
      }),
    onSuccess: (res) => {
      toast('success', `${res.created} flashcards created (${res.generationMode === 'extractive' ? 'from your materials' : 'AI generated'})`);
      setGenOpen(false);
      setForm({ courseId: '', topic: '', count: 10 });
      void queryClient.invalidateQueries({ queryKey: ['flashcards'] });
    },
    onError: (err) => toast('error', err instanceof Error ? err.message : 'Generation failed'),
  });

  const update = useMutation({
    mutationFn: (input: { id: string; status?: string; isDifficult?: boolean }) => aiApi.updateFlashcard(input.id, { status: input.status, isDifficult: input.isDifficult }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['flashcards'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => aiApi.deleteFlashcard(id),
    onSuccess: () => {
      toast('success', 'Card deleted');
      void queryClient.invalidateQueries({ queryKey: ['flashcards'] });
    },
  });

  return (
    <div>
      <PageHeader
        title="Flashcards"
        subtitle="Generated from your uploaded materials. Flip, review and mark mastery."
        action={<Button onClick={() => setGenOpen(true)}><Sparkles className="h-4 w-4" /> Generate flashcards</Button>}
      />

      {isLoading ? (
        <Skeleton className="h-96" />
      ) : !data || data.flashcards.length === 0 ? (
        <EmptyState icon={<Layers className="h-6 w-6" />} title="No flashcards yet" message="Generate a deck from any of your courses — the cards are built from your own lecture notes." action={<Button size="sm" onClick={() => setGenOpen(true)}>Generate flashcards</Button>} />
      ) : (
        <FlashcardDeck
          cards={data.flashcards}
          stats={data.stats}
          onStatus={(id, status) => update.mutate({ id, status })}
          onDifficult={(id, difficult) => update.mutate({ id, isDifficult: difficult })}
          onDelete={(id) => remove.mutate(id)}
        />
      )}

      <Modal open={genOpen} onClose={() => setGenOpen(false)} title="Generate flashcards">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            generate.mutate();
          }}
        >
          <Field label="Course">
            <Select required value={form.courseId} onChange={(e) => setForm((f) => ({ ...f, courseId: e.target.value }))}>
              <option value="">— Select course —</option>
              {(courses.data?.courses ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.code} — {c.title}</option>
              ))}
            </Select>
          </Field>
          <Field label="Topic focus" hint="Optional">
            <Input value={form.topic} onChange={(e) => setForm((f) => ({ ...f, topic: e.target.value }))} placeholder="e.g. finite automata" />
          </Field>
          <Field label="How many cards">
            <Input type="number" min={3} max={30} value={form.count} onChange={(e) => setForm((f) => ({ ...f, count: Number(e.target.value) }))} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setGenOpen(false)}>Cancel</Button>
            <Button type="submit" loading={generate.isPending}>Generate</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function FlashcardDeck({
  cards,
  stats,
  onStatus,
  onDifficult,
  onDelete,
}: {
  cards: Flashcard[];
  stats: Record<string, number>;
  onStatus: (id: string, status: string) => void;
  onDifficult: (id: string, difficult: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = cards[Math.min(index, cards.length - 1)];
  const mastered = stats.mastered ?? 0;
  const pct = cards.length > 0 ? Math.round((mastered / cards.length) * 100) : 0;

  const go = (delta: number) => {
    setFlipped(false);
    setIndex((i) => (i + delta + cards.length) % cards.length);
  };

  const markMastered = () => {
    onStatus(card.id, 'mastered');
    go(1);
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-1.5 flex items-center justify-between text-xs text-slate-500">
          <span>
            {mastered} of {cards.length} mastered
          </span>
          <span className="flex gap-1.5">
            <Badge tone="green">{stats.mastered ?? 0} mastered</Badge>
            <Badge tone="amber">{stats.learning ?? 0} learning</Badge>
            <Badge>{stats.new ?? 0} new</Badge>
          </span>
        </div>
        <ProgressBar value={pct} tone="green" />
      </Card>

      {/* Card */}
      <div className="perspective-1000 mx-auto max-w-xl">
        <div
          onClick={() => setFlipped((f) => !f)}
          className={cn(
            'preserve-3d relative flex h-64 w-full cursor-pointer items-center justify-center rounded-2xl border p-8 text-center shadow-card transition-transform duration-500',
            flipped && 'rotate-y-180',
            card.is_difficult ? 'border-rose-200' : 'border-slate-200',
          )}
        >
          {/* Front */}
          <div className="backface-hidden absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-white p-8">
            <Badge tone={card.status === 'mastered' ? 'green' : card.status === 'learning' ? 'amber' : 'gray'} className="absolute left-4 top-4 capitalize">
              {card.status}
            </Badge>
            {card.is_difficult && <Badge tone="rose" className="absolute right-4 top-4">Difficult</Badge>}
            {card.course_code && <Badge tone="blue" className="absolute bottom-4 left-4">{card.course_code}</Badge>}
            <p className="text-lg font-semibold text-slate-900">{card.front}</p>
            <p className="mt-3 text-[11px] uppercase tracking-wide text-slate-400">Click to flip</p>
          </div>
          {/* Back */}
          <div className="backface-hidden rotate-y-180 absolute inset-0 flex items-center justify-center overflow-y-auto rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 p-8 text-white">
            <p className="text-sm leading-relaxed">{card.back}</p>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="mx-auto flex max-w-xl items-center justify-between">
        <Button variant="outline" onClick={() => go(-1)}>
          <ArrowLeft className="h-4 w-4" /> Prev
        </Button>
        <div className="flex gap-2">
          <Button variant="ghost" title="Mark difficult" onClick={() => onDifficult(card.id, !card.is_difficult)}>
            <ThumbsDown className={cn('h-4 w-4', card.is_difficult && 'text-rose-500')} />
          </Button>
          <Button variant="ghost" title="Still learning" onClick={() => onStatus(card.id, 'learning')}>
            <RotateCcw className="h-4 w-4" />
          </Button>
          <Button title="Mark mastered & next" onClick={markMastered}>
            <GraduationCap className="h-4 w-4" /> Mastered
          </Button>
          <Button variant="ghost" title="Delete card" onClick={() => { onDelete(card.id); go(0); }}>
            <Trash2 className="h-4 w-4 text-slate-400" />
          </Button>
        </div>
        <Button variant="outline" onClick={() => go(1)}>
          Next <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
      <p className="text-center text-xs text-slate-400">
        Card {index + 1} of {cards.length}
      </p>
    </div>
  );
}
