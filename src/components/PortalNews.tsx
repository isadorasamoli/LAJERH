import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowRight, Briefcase, Kanban, Megaphone, Send, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import type { TabType } from '../App';
import { Opportunity, fmtDate, loadOpenings, loadTasks, openOpportunities, openProjectsAt } from '../lib/portal';
import {
  PortalUpdate, Profile, UPDATE_CAP, XP, currentSeason, deleteUpdate, loadProfiles, loadUpdates, publishUpdate, touchProfile,
} from '../lib/season';
import { Avatar } from './SeasonPage';
import { Empty, Loading, PageHeader, SectionTitle, btn, chip, chipColor, panel } from './PortalUI';

const field = 'mt-1 w-full bg-[rgba(255,255,255,0.04)] border border-[var(--color-ink-faint)] text-sm text-gray-100 px-3 py-2';

export default function PortalNews({ user, isAdmin, onNavigate }: { user: User; isAdmin: boolean; onNavigate: (tab: TabType) => void }) {
  const [updates, setUpdates] = useState<PortalUpdate[] | null>(null);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [filter, setFilter] = useState<'tudo' | 'portal' | Opportunity['kind']>('tudo');
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [me, setMe] = useState<Profile | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = () => loadUpdates().then(setUpdates).catch(() => { setUpdates([]); toast.error('Não consegui carregar as novidades.'); });

  useEffect(() => {
    void reload();
    Promise.all([loadOpenings(), loadTasks()]).then(([o, t]) => setOpportunities(openOpportunities(o, t)))
      .catch(err => { console.error(err); toast.error('Não consegui carregar as vagas e tarefas.'); });
    loadProfiles().then(setProfiles).catch(() => undefined);
    touchProfile(user).then(setMe).catch(() => undefined);
  }, [user]);

  const byUid = useMemo(() => new Map(profiles.map(p => [p.uid, p])), [profiles]);
  const season = currentSeason();
  const mineThisSeason = (updates || []).filter(u => u.authorUid === user.uid && u.season === season.id).length;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!me) return;
    if (!title.trim() || !description.trim()) { toast.error('Preencha o título e o que mudou.'); return; }
    setSaving(true);
    try {
      await publishUpdate(user, me, title, description);
      setTitle('');
      setDescription('');
      toast.success(mineThisSeason < UPDATE_CAP ? `Novidade publicada! +${XP.update} XP` : 'Novidade publicada!', { icon: '📣' });
      await reload();
    } catch (err) {
      console.error(err);
      toast.error('Não consegui publicar.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (u: PortalUpdate) => {
    if (!window.confirm(`Apagar a novidade "${u.title}"? O XP dela sai do ranking na próxima atualização.`)) return;
    try {
      await deleteUpdate(u.id);
      setUpdates(list => (list || []).filter(x => x.id !== u.id));
    } catch (err) {
      console.error(err);
      toast.error('Não consegui apagar.');
    }
  };

  const feed = [
    ...(updates || []).map(update => ({ kind: 'portal' as const, createdAt: update.createdAt, update })),
    ...opportunities.map(item => ({ kind: item.kind, createdAt: item.createdAt, item })),
  ].filter(x => filter === 'tudo' || x.kind === filter).sort((a, b) => b.createdAt - a.createdAt);
  const goTo = (kind: Opportunity['kind']) => { openProjectsAt(kind); onNavigate('projects'); };

  if (!updates) return <Loading>Carregando as novidades…</Loading>;

  return (
    <div className="w-full max-w-4xl mx-auto pb-16 text-left">
      <PageHeader icon={<Megaphone size={26} />} title="Novidades do portal" subtitle="Atualizações do site, vagas nos projetos e tarefas do mural" />

      {isAdmin && (
        <form onSubmit={e => void submit(e)} className={`${panel} p-5 mb-10 grid gap-4`}>
          <div>
            <div className="text-sm font-bold text-white">Publicar uma novidade</div>
            <p className="text-xs text-gray-400 mt-1">
              Publique depois de colocar a atualização no ar. Fica público para todos os membros, com o seu nome.
              Cada novidade vale +{XP.update} XP para quem publica, até {UPDATE_CAP} por temporada
              (você já publicou {mineThisSeason} na {season.name}).
            </p>
          </div>
          <label className="text-xs text-gray-400">
            Título
            <input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} placeholder="Ex.: Temporada 2027 e mural de &quot;valeu!&quot;" className={field} />
          </label>
          <label className="text-xs text-gray-400">
            O que mudou?
            <textarea required maxLength={1000} rows={4} value={description} onChange={e => setDescription(e.target.value)} placeholder="Explique em poucas linhas o que os membros vão encontrar de novo." className={`${field} resize-y`} />
            <span className="block text-right text-gray-500">{description.length}/1000</span>
          </label>
          <div><button className={btn.primary} disabled={saving || !me}><Send size={13} /> {saving ? 'Publicando…' : 'Publicar novidade'}</button></div>
        </form>
      )}

      <SectionTitle title="Últimas novidades" subtitle="Vagas e tarefas entram sozinhas quando abrem e saem quando são preenchidas." />
      <div className="flex flex-wrap gap-2 mb-4">
        {([['tudo', 'Tudo'], ['portal', 'Portal'], ['vaga', 'Vagas'], ['tarefa', 'Tarefas']] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} className={filter === id ? btn.soft : btn.ghost} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {!feed.length ? <Empty>{filter === 'vaga' ? 'Nenhuma vaga aberta agora.' : filter === 'tarefa' ? 'Nenhuma tarefa aberta no mural agora.' : 'Nenhuma novidade por aqui ainda.'}</Empty> : (
        <ol className="space-y-4">
          {feed.map(entry => 'item' in entry ? <OpportunityCard key={entry.item.id} item={entry.item} onOpen={goTo} /> : [entry.update].map(u => (
            <li key={u.id} className={`${panel} p-5`}>
              <div className="flex items-start gap-3">
                <Avatar profile={byUid.get(u.authorUid)} size="sm" />
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-white break-words">{u.title}</h3>
                  <div className="text-xs text-gray-500">{u.authorName} · {fmtDate(u.createdAt, true)}</div>
                </div>
                {isAdmin && (
                  <button type="button" className="text-gray-500 hover:text-red-300 cursor-pointer shrink-0" aria-label="Apagar novidade" onClick={() => void remove(u)}><Trash2 size={14} /></button>
                )}
              </div>
              <p className="mt-3 text-sm text-gray-200 whitespace-pre-wrap break-words">{u.description}</p>
            </li>
          )))}
        </ol>
      )}
    </div>
  );
}

function OpportunityCard({ item, onOpen }: { item: Opportunity; onOpen: (kind: Opportunity['kind']) => void }) {
  const job = item.kind === 'vaga';
  const Icon = job ? Briefcase : Kanban;
  return (
    <li className={`${panel} p-5`}>
      <div className="flex items-start gap-3">
        <Icon size={20} className={`mt-0.5 shrink-0 ${job ? 'text-amber-300' : 'text-emerald-300'}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold text-white break-words">{item.title}</h3>
          <div className="text-xs text-gray-500 break-words">{[item.project, item.createdAt ? fmtDate(item.createdAt, true) : ''].filter(Boolean).join(' · ')}</div>
        </div>
        <span className={`${chip} ${job ? chipColor.amber : chipColor.green}`}>{job ? 'Vaga' : 'Tarefa'}</span>
      </div>
      {item.description && <p className="mt-3 text-sm text-gray-200 whitespace-pre-wrap break-words line-clamp-4">{item.description}</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-gray-400">{[item.beginners ? 'Aceita iniciantes' : '', item.detail].filter(Boolean).join(' · ')}</span>
        <button type="button" className={btn.ghost} onClick={() => onOpen(item.kind)}>{job ? 'Ver vagas' : 'Ver no mural'} <ArrowRight size={13} /></button>
      </div>
    </li>
  );
}
