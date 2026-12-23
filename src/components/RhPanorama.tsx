import { FormEvent, useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowLeft, Download, Mail } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { fmtDate } from '../lib/portal';
import { surveyGmailLink } from '../lib/survey';
import {
  AREAS, CRITERIA, Candidate, PselConfig, Review, STAGES, Scores, Stage, TEXT_QUESTIONS, candidatesCsv, endOfDay, fmtScore, isOpen,
  loadCandidates, reading, saveConfig, saveReview, saveStage, stageEmail, stageLabel, summarize,
} from '../lib/rhSelection';
import { Empty, Loading, SectionTitle, Stat, btn, chip, chipColor, input, panel } from './PortalUI';

const stageColor: Record<Stage, string> = { analise: chipColor.gray, entrevista: chipColor.blue, aprovado: chipColor.green, espera: chipColor.amber, nao: chipColor.gray };
/** Quanto maior a nota, mais forte o verde. O número sempre aparece junto. */
const heat = (n: number | null) => (n === null ? undefined : { background: `rgba(16,185,129,${(Math.max(0, n - 1) / 4) * 0.5})` });

export default function RhPanorama({ user, config, onConfig }: { user: User; config: PselConfig; onConfig: (c: PselConfig) => void }) {
  const [list, setList] = useState<Candidate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState('');
  const [stage, setStage] = useState<Stage | ''>('');
  const [area, setArea] = useState('');
  const [order, setOrder] = useState<'nota' | 'pendentes' | 'nome'>('nota');

  useEffect(() => {
    loadCandidates().then(setList).catch(err => { console.error('Falha ao carregar os candidatos', err); setFailed(true); });
  }, []);

  const mine = (c: Candidate) => c.reviews.some(r => r.reviewerUid === user.uid);
  const shown = useMemo(() => (list || [])
    .filter(c => (!stage || c.stage === stage) && (!area || c.app.areas.includes(area)))
    .sort((a, b) => {
      const byName = a.app.name.localeCompare(b.app.name);
      if (order === 'nome') return byName;
      if (order === 'pendentes') return Number(mine(a)) - Number(mine(b)) || byName;
      // A própria inscrição fica no fim: a posição na lista revelaria a nota.
      const rank = (c: Candidate) => (c.app.uid === user.uid ? -1 : c.average ?? 0);
      return rank(b) - rank(a) || byName;
    }), [list, stage, area, order]);

  if (failed) return <Empty>Não consegui carregar os candidatos. Confira se as regras do Firestore foram publicadas.</Empty>;
  if (!list) return <Loading>Carregando os candidatos…</Loading>;

  const update = (next: Candidate) => setList(prev => (prev || []).map(c => (c.app.id === next.app.id ? next : c)));
  const current = list.find(c => c.app.id === openId);
  if (current) return <CandidateDetail key={current.app.id} user={user} candidate={current} onChange={update} onBack={() => setOpenId('')} />;

  const approved = list.filter(c => c.stage === 'aprovado');
  const toReview = list.filter(c => c.app.uid !== user.uid && !mine(c)).length;

  const download = () => {
    const url = URL.createObjectURL(new Blob([candidatesCsv(shown.filter(c => c.app.uid !== user.uid))], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'processo-seletivo-rh.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-10">
      <Enrollment config={config} onConfig={onConfig} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Inscritos" value={list.length} />
        <Stat label="Você ainda não avaliou" value={toReview} tone={toReview ? 'text-amber-300' : 'text-white'} />
        <Stat label="Em entrevista" value={list.filter(c => c.stage === 'entrevista').length} />
        <Stat label="Aprovados" value={approved.length} tone="text-emerald-300" />
      </div>

      <section>
        <SectionTitle
          title="Comparar candidatos"
          subtitle="Notas de 1 a 5, na média de quem avaliou. Clique no nome para ler as respostas e avaliar. A nota ajuda a comparar, mas a decisão é de vocês."
          actions={shown.length ? <button className={btn.ghost} onClick={download}><Download size={13} /> Baixar planilha</button> : undefined}
        />
        {!list.length ? <Empty>Ninguém se inscreveu ainda.</Empty> : <>
          <div className="grid gap-3 sm:grid-cols-3 mb-4">
            <select aria-label="Filtrar por etapa" className={input} value={stage} onChange={e => setStage(e.target.value as Stage | '')}>
              <option value="">Todas as etapas</option>
              {STAGES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select aria-label="Filtrar por área" className={input} value={area} onChange={e => setArea(e.target.value)}>
              <option value="">Todas as áreas</option>
              {AREAS.map(a => <option key={a}>{a}</option>)}
            </select>
            <select aria-label="Ordenar" className={input} value={order} onChange={e => setOrder(e.target.value as typeof order)}>
              <option value="nota">Maior nota primeiro</option>
              <option value="pendentes">Faltam avaliar primeiro</option>
              <option value="nome">Ordem alfabética</option>
            </select>
          </div>
          {!shown.length ? <Empty>Ninguém com esses filtros.</Empty> : (
            <div className={`${panel} overflow-x-auto`}>
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="text-xs text-gray-400 text-left border-b border-[var(--color-ink-faint)]">
                    <th className="p-3 font-normal">Pessoa</th>
                    <th className="p-3 font-normal text-center">Média</th>
                    {CRITERIA.map(c => <th key={c.id} className="p-3 font-normal text-center">{c.label}</th>)}
                    <th className="p-3 font-normal">Disponibilidade</th>
                    <th className="p-3 font-normal">Etapa</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(c => {
                    const own = c.app.uid === user.uid;
                    const r = reading(c);
                    return (
                      <tr key={c.app.id} className="border-b border-[var(--color-ink-faint)] last:border-0">
                        <td className="p-3">
                          <button className="font-bold text-white hover:text-emerald-300 underline-offset-4 hover:underline text-left cursor-pointer" onClick={() => setOpenId(c.app.id)}>{c.app.name}</button>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {own ? <span className={`${chip} ${chipColor.gray}`}>Sua inscrição</span> : <span className={`${chip} ${chipColor[r.tone]}`}>{r.label}</span>}
                            {!own && !mine(c) && <span className={`${chip} ${chipColor.amber}`}>Avalie</span>}
                          </div>
                        </td>
                        <td className="p-3 text-center">
                          <b className="text-lg text-white">{own ? '—' : fmtScore(c.average)}</b>
                          {!own && <div className="text-xs text-gray-400 whitespace-nowrap">{c.reviews.length} {c.reviews.length === 1 ? 'avaliação' : 'avaliações'}</div>}
                        </td>
                        {CRITERIA.map(k => (
                          <td key={k.id} className="p-1.5 text-center text-white"><span className="block py-2.5" style={own ? undefined : heat(c.byCriterion[k.id])}>{own ? '—' : fmtScore(c.byCriterion[k.id])}</span></td>
                        ))}
                        <td className="p-3 text-gray-300">{c.app.hours}</td>
                        <td className="p-3"><span className={`${chip} ${stageColor[c.stage]}`}>{stageLabel(c.stage)}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>}
      </section>

      {!!list.length && (
        <section>
          <SectionTitle title="Como fica a equipe" subtitle="Quem já foi aprovado para cada área e quantos inscritos têm interesse nela. Ajuda a ver onde ainda falta gente." />
          <ul className={`${panel} divide-y divide-[var(--color-ink-faint)]`}>
            {AREAS.map(a => {
              const team = approved.filter(c => c.app.areas.includes(a));
              return (
                <li key={a} className="px-4 py-3 grid gap-1 sm:grid-cols-[16rem_1fr_auto] sm:items-center text-sm">
                  <b className="text-white">{a}</b>
                  <span className={team.length ? 'text-emerald-300' : 'text-gray-400'}>{team.length ? team.map(c => c.app.name).join(', ') : 'Ninguém aprovado ainda'}</span>
                  <span className="text-xs text-gray-400">{list.filter(c => c.app.areas.includes(a)).length} com interesse</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function Enrollment({ config, onConfig }: { config: PselConfig; onConfig: (c: PselConfig) => void }) {
  const open = isOpen(config);
  const [date, setDate] = useState(config.deadlineAt ? new Date(config.deadlineAt - 3 * 3_600_000).toISOString().slice(0, 10) : '');
  const [saving, setSaving] = useState(false);

  const save = async (next: PselConfig, message: string) => {
    setSaving(true);
    try {
      await saveConfig(next);
      onConfig(next);
      toast.success(message);
    } catch (err) {
      console.error(err);
      toast.error('Não consegui salvar. Confira se as regras do Firestore foram publicadas.');
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const deadlineAt = endOfDay(date);
    if (!(deadlineAt > Date.now())) { toast.error('Escolha um prazo a partir de hoje.'); return; }
    void save({ open: true, deadlineAt }, open ? 'Prazo atualizado.' : 'Inscrições abertas!');
  };

  return (
    <form onSubmit={submit} className={`${panel} p-5 flex flex-wrap items-end justify-between gap-4 ${open ? 'border-emerald-500/40' : ''}`}>
      <div>
        <div className="font-bold text-white">{open ? `Inscrições abertas até ${fmtDate(config.deadlineAt)}` : 'Inscrições fechadas'}</div>
        <p className="text-xs text-gray-400 mt-1">{open ? 'Quem ainda não se inscreveu vê um aviso no painel.' : 'Escolha o último dia e abra quando estiver tudo pronto.'}</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-gray-400">Último dia
          <input type="date" required className={`${input} mt-1 [color-scheme:dark]`} value={date} onChange={e => setDate(e.target.value)} />
        </label>
        <button className={`${btn.primary} py-2.5`} disabled={saving}>{open ? 'Mudar prazo' : 'Abrir inscrições'}</button>
        {open && <button type="button" className={`${btn.ghost} py-2.5`} disabled={saving} onClick={() => void save({ ...config, open: false }, 'Inscrições fechadas.')}>Fechar agora</button>}
      </div>
    </form>
  );
}

function CandidateDetail({ user, candidate: c, onChange, onBack }: { user: User; candidate: Candidate; onChange: (c: Candidate) => void; onBack: () => void }) {
  const own = c.app.uid === user.uid;
  const myReview = c.reviews.find(r => r.reviewerUid === user.uid);
  const [scores, setScores] = useState<Partial<Scores>>(myReview?.scores || {});
  const [notes, setNotes] = useState(myReview?.notes || '');
  const [saving, setSaving] = useState(false);
  const email = stageEmail(c);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const missing = CRITERIA.find(k => !scores[k.id]);
    if (missing) { toast.error(`Dê uma nota para ${missing.label}.`); return; }
    setSaving(true);
    try {
      const review = await saveReview(user, c.app, scores as Scores, notes);
      onChange(summarize(c.app, [...c.reviews.filter(r => r.reviewerUid !== user.uid), review], c.stage, c.involvement));
      toast.success('Avaliação salva!');
    } catch (err) {
      console.error(err);
      toast.error('Não consegui salvar a avaliação.');
    } finally {
      setSaving(false);
    }
  };

  const changeStage = async (stage: Stage) => {
    try {
      await saveStage(c.app, stage, user);
      onChange({ ...c, stage });
    } catch (err) {
      console.error(err);
      toast.error('Não consegui mudar a etapa.');
    }
  };

  return (
    <div>
      <button className={`${btn.ghost} mb-5`} onClick={onBack}><ArrowLeft size={13} /> Todos os candidatos</button>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h3 className="text-xl font-bold text-white break-words">{c.app.name}</h3>
          <p className="text-sm text-gray-400 break-words">{c.app.email} · {c.app.contact}</p>
        </div>
        {!own && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-gray-400">Etapa
              <select className={`${input} mt-1`} value={c.stage} onChange={e => void changeStage(e.target.value as Stage)}>
                {STAGES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            {email && <a className={`${btn.soft} py-2.5`} href={surveyGmailLink(c.app.email, [], email)} target="_blank" rel="noopener noreferrer"><Mail size={13} /> Escrever e-mail</a>}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr] items-start">
        <div className="space-y-5 min-w-0">
          <dl className={`${panel} p-5 grid gap-4 sm:grid-cols-2 text-sm`}>
            {[
              ['Tempo na LAJE', c.app.memberSince], ['Disponibilidade', c.app.hours],
              ['Áreas de interesse', c.app.areas.join(', ')], ['Experiências', c.app.experiences.join(', ')],
              ['No portal (não entra na nota)', `Projetos: ${c.involvement.projects} · Tarefas entregues: ${c.involvement.tasks} · Eventos: ${c.involvement.events}`],
            ].map(([label, value]) => <div key={label}><dt className="text-xs text-gray-400">{label}</dt><dd className="text-gray-100 mt-0.5">{value}</dd></div>)}
          </dl>
          {TEXT_QUESTIONS.filter(q => c.app[q.key]).map(q => (
            <div key={q.key} className={`${panel} p-5`}>
              <h4 className="text-sm font-bold text-white">{q.title}</h4>
              <p className="mt-2 text-sm text-gray-200 whitespace-pre-wrap break-words leading-relaxed">{c.app[q.key]}</p>
            </div>
          ))}
          <details className={`${panel} p-5`}>
            <summary className="cursor-pointer text-sm font-bold text-white">Perguntas para a entrevista</summary>
            <p className="mt-2 text-xs text-gray-400">Faça as mesmas perguntas para todo mundo. Assim a comparação fica justa.</p>
            <ol className="mt-3 space-y-2 text-sm text-gray-200 list-decimal pl-5">{CRITERIA.map(k => <li key={k.id}>{k.ask}</li>)}</ol>
          </details>
        </div>

        {own ? <Empty>Esta é a sua inscrição. Outra pessoa da diretoria precisa avaliar.</Empty> : (
          <div className="space-y-5 min-w-0">
            <form onSubmit={e => void submit(e)} className={`${panel} p-5`}>
              <h4 className="font-bold text-white">{myReview ? 'Sua avaliação' : 'Avaliar'}</h4>
              <p className="text-xs text-gray-400 mt-1">1: não demonstrou · 3: adequado · 5: destaque. Depois da entrevista, você pode ajustar.</p>
              <div className="mt-4 space-y-5">
                {CRITERIA.map(k => (
                  <fieldset key={k.id}>
                    <legend className="text-sm text-white">{k.label}</legend>
                    <p className="text-xs text-gray-400 mb-2">{k.look}</p>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[1, 2, 3, 4, 5].map(n => (
                        <label key={n} className={`text-center py-2 text-sm border cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-emerald-300 ${scores[k.id] === n ? 'bg-emerald-500 text-gray-950 border-emerald-500 font-bold' : 'border-gray-700 text-gray-300 hover:border-emerald-500/60'}`}>
                          <input type="radio" name={k.id} value={n} checked={scores[k.id] === n} onChange={() => setScores(s => ({ ...s, [k.id]: n }))} className="sr-only" />{n}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ))}
                <label className="block text-xs text-gray-400">Observações
                  <textarea className={`${input} mt-1 resize-y`} rows={4} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="O que na resposta te fez dar essas notas?" />
                </label>
              </div>
              <button className={`${btn.primary} mt-4 py-2.5`} disabled={saving}>{saving ? 'Salvando…' : myReview ? 'Atualizar avaliação' : 'Salvar avaliação'}</button>
            </form>
            <OtherReviews reviews={c.reviews.filter(r => r.reviewerUid !== user.uid)} visible={!!myReview} />
          </div>
        )}
      </div>
    </div>
  );
}

/** As notas dos outros só aparecem depois da sua, para uma opinião não puxar a outra. */
function OtherReviews({ reviews, visible }: { reviews: Review[]; visible: boolean }) {
  if (!reviews.length) return <Empty>Ninguém mais avaliou ainda. O ideal são pelo menos duas pessoas.</Empty>;
  if (!visible) return <Empty>{reviews.length === 1 ? 'Outra pessoa já avaliou.' : `${reviews.length} pessoas já avaliaram.`} Salve a sua avaliação para ver o que acharam.</Empty>;
  return (
    <div className={`${panel} p-5`}>
      <h4 className="font-bold text-white mb-3">Outras avaliações</h4>
      <ul className="space-y-4">
        {reviews.map(r => (
          <li key={r.id} className="text-sm">
            <b className="text-gray-100">{r.reviewerName}</b> <span className="text-xs text-gray-500">{fmtDate(r.updatedAt)}</span>
            <div className="mt-1 text-xs text-gray-300">{CRITERIA.map(k => `${k.label}: ${r.scores[k.id]}`).join(' · ')}</div>
            {r.notes && <p className="mt-1 text-gray-200 whitespace-pre-wrap break-words">{r.notes}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
