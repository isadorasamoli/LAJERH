import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { Award, Heart, Send, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { fmtDate } from '../lib/portal';
import {
  BONUS_MAX, Bonus, Profile, Thanks, XP, currentSeason, deleteBonus, deleteThanks, giveBonus, loadBonuses, loadProfiles, loadThanks,
  sendThanks, touchProfile,
} from '../lib/season';
import { Avatar } from './SeasonPage';
import { Empty, Loading, PageHeader, SectionTitle, btn, panel } from './PortalUI';

const MAX = 280;
const field = 'mt-1 w-full bg-[rgba(255,255,255,0.04)] border border-[var(--color-ink-faint)] text-sm text-gray-100 px-2 py-2';

/** Só diretoria. A lista de pessoas já vem sem quem está dando o bônus. */
function BonusForm({ user, me, people, onGiven }: { user: User; me: Profile | null; people: Profile[]; onGiven: () => void }) {
  const [to, setTo] = useState('');
  const [xp, setXp] = useState(50);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const target = people.find(p => p.uid === to);
    if (!me || !target) { toast.error('Escolha quem recebe o bônus.'); return; }
    if (!reason.trim()) { toast.error('Escreva o motivo. Ele fica público no mural.'); return; }
    if (!window.confirm(`Dar +${xp} XP para ${target.name}?\n\nMotivo: ${reason.trim()}\n\nO bônus fica público no mural, com o seu nome.`)) return;
    setSaving(true);
    try {
      await giveBonus(user, me, target, xp, reason);
      setTo(''); setReason(''); setXp(50);
      toast.success('Bônus dado!');
      onGiven();
    } catch (err) {
      console.error(err);
      toast.error('Não consegui dar o bônus.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={e => void submit(e)} className={`${panel} p-5 mb-10 grid gap-4 border-amber-500/40`}>
      <div>
        <div className="text-sm font-bold text-amber-200 flex items-center gap-2"><Award size={16} /> Bônus da diretoria</div>
        <p className="text-xs text-gray-400 mt-1">
          Reconheça uma contribuição que o portal não conta sozinho. O bônus vale na {currentSeason().name} e aparece para todo mundo
          no mural, com o seu nome e o motivo. Você não pode dar bônus para si mesmo: peça para outra pessoa da diretoria.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <label className="text-xs text-gray-400">
          Para quem?
          <select required value={to} onChange={e => setTo(e.target.value)} className={field}>
            <option value="">Escolha um membro</option>
            {people.map(p => <option key={p.uid} value={p.uid}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-xs text-gray-400">
          Quanto XP? (até {BONUS_MAX})
          <input type="number" required min={5} max={BONUS_MAX} step={5} value={xp} onChange={e => setXp(Number(e.target.value))} className={field} />
        </label>
      </div>
      <label className="text-xs text-gray-400">
        Motivo (fica público)
        <input required maxLength={200} value={reason} onChange={e => setReason(e.target.value)} placeholder="Ex.: atualizações do portal da LAJE" className={field} />
      </label>
      <div><button className={btn.amber} disabled={saving || !me}><Award size={13} /> {saving ? 'Salvando…' : 'Dar bônus'}</button></div>
    </form>
  );
}

export default function ThanksWall({ user, isAdmin }: { user: User; isAdmin: boolean }) {
  const [me, setMe] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [thanks, setThanks] = useState<Thanks[]>([]);
  const [bonuses, setBonuses] = useState<Bonus[]>([]);
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [filter, setFilter] = useState<'todos' | 'meus'>('todos');

  const reload = () => Promise.all([
    loadThanks().then(setThanks),
    loadBonuses().then(setBonuses).catch(() => setBonuses([])),
  ]).catch(() => toast.error('Não consegui carregar o mural.'));

  useEffect(() => {
    touchProfile(user).then(setMe).catch(() => undefined);
    loadProfiles().then(setProfiles).catch(() => setProfiles([]));
    void reload();
  }, [user]);

  const byUid = useMemo(() => new Map((profiles || []).map(p => [p.uid, p])), [profiles]);
  const others = (profiles || []).filter(p => p.uid !== user.uid);
  const mine = (x: { toUid: string; fromUid: string }) => filter === 'todos' || x.toUid === user.uid || x.fromUid === user.uid;
  const shown = [
    ...thanks.filter(mine).map(t => ({ kind: 'thanks' as const, item: t })),
    ...bonuses.filter(mine).map(b => ({ kind: 'bonus' as const, item: b })),
  ].sort((a, b) => b.item.createdAt - a.item.createdAt);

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

  const removeBonus = async (b: Bonus) => {
    if (!window.confirm(`Apagar o bônus de +${b.xp} XP para ${b.toName}? O XP sai do ranking na próxima atualização.`)) return;
    try {
      await deleteBonus(b.id);
      setBonuses(list => list.filter(x => x.id !== b.id));
    } catch (err) {
      console.error(err);
      toast.error('Não consegui apagar.');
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

      {isAdmin && <BonusForm user={user} me={me} people={others} onGiven={() => void reload()} />}

      <SectionTitle
        title="Agradecimentos e bônus"
        actions={
          <div className="flex gap-1" role="group" aria-label="Filtrar agradecimentos">
            <button type="button" aria-pressed={filter === 'todos'} className={filter === 'todos' ? btn.primary : btn.ghost} onClick={() => setFilter('todos')}>Todos</button>
            <button type="button" aria-pressed={filter === 'meus'} className={filter === 'meus' ? btn.primary : btn.ghost} onClick={() => setFilter('meus')}>Comigo</button>
          </div>
        }
      />
      {!shown.length ? <Empty>Nada por aqui ainda. Que tal mandar o primeiro "valeu!"?</Empty> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {shown.map(({ kind, item }) => kind === 'bonus' ? (
            <li key={`b-${item.id}`} className={`${panel} p-4 border-amber-500/40 bg-amber-500/5`}>
              <div className="flex items-center gap-2 text-sm">
                <Award size={18} className="text-amber-300 shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate text-gray-300"><b className="text-amber-200">+{item.xp} XP</b> para <b className="text-white">{item.toName}</b></span>
                {isAdmin && (
                  <button type="button" className="ml-auto text-gray-500 hover:text-red-300 cursor-pointer shrink-0" aria-label="Apagar bônus" onClick={() => void removeBonus(item)}><Trash2 size={14} /></button>
                )}
              </div>
              <p className="mt-2 text-sm text-gray-100 break-words">{item.reason}</p>
              <div className="mt-2 text-xs text-gray-500">Bônus da diretoria dado por {item.fromName} · {fmtDate(item.createdAt, true)}</div>
            </li>
          ) : (() => { const t = item; return (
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
          ); })())}
        </ul>
      )}
    </div>
  );
}
