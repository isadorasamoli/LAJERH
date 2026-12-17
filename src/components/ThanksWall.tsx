import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { Heart, Send, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { fmtDate } from '../lib/portal';
import { Profile, Thanks, XP, deleteThanks, loadProfiles, loadThanks, sendThanks, touchProfile } from '../lib/season';
import { Avatar } from './SeasonPage';
import { Empty, Loading, PageHeader, SectionTitle, btn, panel } from './PortalUI';

const MAX = 280;

export default function ThanksWall({ user, isAdmin }: { user: User; isAdmin: boolean }) {
  const [me, setMe] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [thanks, setThanks] = useState<Thanks[]>([]);
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [filter, setFilter] = useState<'todos' | 'meus'>('todos');

  const reload = () => loadThanks().then(setThanks).catch(() => toast.error('Não consegui carregar o mural.'));

  useEffect(() => {
    touchProfile(user).then(setMe).catch(() => undefined);
    loadProfiles().then(setProfiles).catch(() => setProfiles([]));
    void reload();
  }, [user]);

  const byUid = useMemo(() => new Map((profiles || []).map(p => [p.uid, p])), [profiles]);
  const others = (profiles || []).filter(p => p.uid !== user.uid);
  const shown = filter === 'meus' ? thanks.filter(t => t.toUid === user.uid || t.fromUid === user.uid) : thanks;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const target = others.find(p => p.uid === to);
    if (!me || !target) { toast.error('Escolha para quem é o "valeu!".'); return; }
    if (!message.trim()) { toast.error('Escreva o motivo do agradecimento.'); return; }
    setSending(true);
    try {
      await sendThanks(user, me, target, message);
      setMessage('');
      setTo('');
      toast.success(`"Valeu!" enviado para ${target.name.split(' ')[0]}!`, { icon: '💚' });
      await reload();
    } catch (err) {
      console.error(err);
      toast.error('Não consegui enviar. Tente de novo.');
    } finally {
      setSending(false);
    }
  };

  const remove = async (t: Thanks) => {
    if (!window.confirm('Apagar este agradecimento do mural?')) return;
    try {
      await deleteThanks(t.id);
      setThanks(list => list.filter(x => x.id !== t.id));
    } catch (err) {
      console.error(err);
      toast.error('Não consegui apagar.');
    }
  };

  if (!profiles) return <Loading>Abrindo o mural…</Loading>;

  return (
    <div className="w-full max-w-4xl mx-auto pb-16 text-left">
      <PageHeader icon={<Heart size={26} />} title='Mural de "valeu!"' subtitle="Agradeça publicamente quem te ajudou. Quem recebe ganha XP na Temporada." />

      <form onSubmit={e => void submit(e)} className={`${panel} p-5 mb-10 grid gap-4`}>
        <label className="text-xs text-gray-400">
          Para quem?
          <select required value={to} onChange={e => setTo(e.target.value)} className="mt-1 w-full bg-[rgba(255,255,255,0.04)] border border-[var(--color-ink-faint)] text-sm text-gray-100 px-2 py-2">
            <option value="">Escolha um membro</option>
            {others.map(p => <option key={p.uid} value={p.uid}>{p.avatar} {p.name}</option>)}
          </select>
          <span className="block mt-1 text-gray-500">Aparece aqui quem já entrou no portal.</span>
        </label>
        <label className="text-xs text-gray-400">
          Por quê?
          <textarea
            required maxLength={MAX} rows={3} value={message} onChange={e => setMessage(e.target.value)}
            placeholder="Ex.: valeu por me ajudar com o shader da fase 2!"
            className="mt-1 w-full bg-[rgba(255,255,255,0.04)] border border-[var(--color-ink-faint)] text-sm text-gray-100 px-3 py-2 resize-y"
          />
          <span className="block text-right text-gray-500">{message.length}/{MAX}</span>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-gray-500">Cada pessoa diferente que agradece vale +{XP.thanks} XP para quem recebe.</span>
          <button className={btn.primary} disabled={sending || !me}><Send size={13} /> {sending ? 'Enviando…' : 'Mandar "valeu!"'}</button>
        </div>
      </form>

      <SectionTitle
        title="Agradecimentos"
        actions={
          <div className="flex gap-1" role="group" aria-label="Filtrar agradecimentos">
            <button type="button" aria-pressed={filter === 'todos'} className={filter === 'todos' ? btn.primary : btn.ghost} onClick={() => setFilter('todos')}>Todos</button>
            <button type="button" aria-pressed={filter === 'meus'} className={filter === 'meus' ? btn.primary : btn.ghost} onClick={() => setFilter('meus')}>Comigo</button>
          </div>
        }
      />
      {!shown.length ? <Empty>Nenhum "valeu!" ainda. Que tal ser a primeira pessoa?</Empty> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map(t => (
            <li key={t.id} className={`${panel} p-4 ${t.toUid === user.uid ? 'border-emerald-500/40 bg-emerald-500/5' : ''}`}>
              <div className="flex items-center gap-2 text-sm">
                <Avatar profile={byUid.get(t.fromUid)} size="sm" />
                <span className="min-w-0 truncate text-gray-300"><b className="text-white">{t.fromName}</b> → <b className="text-emerald-300">{t.toName}</b></span>
                {(t.fromUid === user.uid || isAdmin) && (
                  <button type="button" className="ml-auto text-gray-500 hover:text-red-300 cursor-pointer shrink-0" aria-label="Apagar agradecimento" onClick={() => void remove(t)}><Trash2 size={14} /></button>
                )}
              </div>
              <p className="mt-2 text-sm text-gray-100 whitespace-pre-wrap break-words">{t.message}</p>
              <div className="mt-2 text-xs text-gray-500">{fmtDate(t.createdAt, true)}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
