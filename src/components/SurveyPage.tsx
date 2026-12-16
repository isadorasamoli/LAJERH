import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, ClipboardList, Copy, Download, Mail } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { fmtDate, loadMyProfile, sameEmail } from '../lib/portal';
import {
  EMAIL_BATCH, EMPTY_ANSWERS, EVENT_OPTIONS, HELP_AREAS, HOURS_OPTIONS, RESEARCH_OPTIONS, SurveyAnswers, SurveyResponse,
  helpAreasText, loadActiveMemberEmails, loadMySurvey, loadSurveyResponses, saveMySurvey, surveyCsv, surveyEmail, surveyGmailLink, surveyUrl,
} from '../lib/survey';
import { Empty, Field, Loading, PageHeader, SectionTitle, Stat, btn, chip, chipColor, input, panel } from './PortalUI';

export default function SurveyPage({ user, isAdmin }: { user: User; isAdmin: boolean }) {
  const [view, setView] = useState<'form' | 'results'>('form');
  return (
    <div className="w-full max-w-4xl mx-auto pb-16 text-left">
      <PageHeader
        icon={<ClipboardList size={26} />}
        title="Pesquisa LAJE 2027"
        subtitle="Conte o que você espera da liga e ajude a planejar o próximo ano"
        actions={isAdmin ? (
          <>
            <button aria-pressed={view === 'form'} className={view === 'form' ? btn.soft : btn.ghost} onClick={() => setView('form')}>Responder</button>
            <button aria-pressed={view === 'results'} className={view === 'results' ? btn.soft : btn.ghost} onClick={() => setView('results')}>Respostas e e-mail</button>
          </>
        ) : undefined}
      />
      {view === 'results' && isAdmin ? <SurveyResults user={user} /> : <SurveyForm user={user} />}
    </div>
  );
}

function Question({ number, title, hint, children }: { number: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className={`${panel} p-5 min-w-0`}>
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true" className="text-sm font-bold text-white"><span className="text-emerald-400 mr-2">{number}.</span>{title}</div>
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
      <div className="mt-3">{children}</div>
    </fieldset>
  );
}

function Options({ name, options, value, onChange }: { name: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2.5">
      {options.map(o => (
        <label key={o} className="flex items-center gap-2 text-sm text-gray-200 cursor-pointer">
          <input type="radio" required name={name} checked={value === o} onChange={() => onChange(o)} className="accent-emerald-500" />
          {o}
        </label>
      ))}
    </div>
  );
}

function SurveyForm({ user }: { user: User }) {
  const [answers, setAnswers] = useState<SurveyAnswers>(EMPTY_ANSWERS);
  const [saved, setSaved] = useState<SurveyResponse | null>(null);
  const [editing, setEditing] = useState(true);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [name, setName] = useState(user.displayName || user.email?.split('@')[0] || 'Membro');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    loadMyProfile(user).then(p => p?.name && setName(p.name)).catch(() => undefined);
    loadMySurvey(user).then(r => {
      if (r) {
        setSaved(r);
        setAnswers(r);
        setEditing(false);
      }
      setStatus('ready');
    }).catch(err => {
      console.error('Falha ao carregar a pesquisa', err);
      setStatus('error');
    });
  }, [user]);

  const set = (patch: Partial<SurveyAnswers>) => setAnswers(prev => ({ ...prev, ...patch }));
  const toggleArea = (area: string) => set({
    helpAreas: answers.helpAreas.includes(area) ? answers.helpAreas.filter(a => a !== area) : [...answers.helpAreas, area],
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const required = [answers.expectations, answers.currentTopics, answers.learnTopics];
    if (answers.attendedEvent === 'Não') required.push(answers.eventDetails);
    if (required.some(v => !v.trim())) { setError('Preencha todas as perguntas obrigatórias.'); return; }
    if (!answers.helpAreas.length) { setError('Marque pelo menos uma área em que você pode ajudar.'); return; }
    try {
      setSaving(true);
      setError('');
      const data = await saveMySurvey(user, name, answers, saved);
      setSaved(data);
      setAnswers(data);
      setEditing(false);
      toast.success('Respostas enviadas. Obrigado!');
    } catch (err) {
      console.error('Falha ao enviar a pesquisa', err);
      setError('Não consegui enviar. Suas respostas continuam aqui: confira a conexão e tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  if (status === 'loading') return <Loading />;
  if (status === 'error') return <Empty>Não consegui carregar a pesquisa. Recarregue a página e, se continuar, avise a diretoria.</Empty>;

  if (saved && !editing) {
    return (
      <section>
        <div className="mb-6 p-4 border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-3 text-sm text-gray-100">
            <CheckCircle2 size={20} className="text-emerald-400 shrink-0" /> Você respondeu em {fmtDate(saved.updatedAt)}. Obrigado!
          </span>
          <button className={btn.soft} onClick={() => setEditing(true)}>Alterar respostas</button>
        </div>
        <AnswerList response={saved} />
      </section>
    );
  }

  const text = (key: 'expectations' | 'currentTopics' | 'learnTopics' | 'eventDetails' | 'suggestions', label: string, required: boolean, placeholder?: string) => (
    <textarea aria-label={label} className={`${input} h-24 resize-y`} maxLength={3000} required={required} placeholder={placeholder} value={answers[key]} onChange={e => set({ [key]: e.target.value })} />
  );

  return (
    <form onSubmit={e => void submit(e)} className="space-y-5">
      <p className="text-sm text-gray-400">
        Suas respostas ficam identificadas com seu nome e e-mail, e só você e a diretoria podem vê-las. Só as sugestões são opcionais.
      </p>
      <Question number={1} title="O que você espera da LAJE em 2027?">
        {text('expectations', 'O que você espera da LAJE em 2027?', true)}
      </Question>
      <Question number={2} title="Quais tópicos do seu interesse você já estuda?">
        {text('currentTopics', 'Quais tópicos do seu interesse você já estuda?', true, 'Ex.: pixel art, Godot, narrativa...')}
      </Question>
      <Question number={3} title="Quais tópicos do seu interesse você quer aprender?">
        {text('learnTopics', 'Quais tópicos do seu interesse você quer aprender?', true, 'Ex.: level design, trilha sonora, Unity...')}
      </Question>
      <Question number={4} title="Em quais áreas você pode ajudar a LAJE?" hint="Marque uma ou mais.">
        <div className="flex flex-wrap gap-x-5 gap-y-2.5">
          {HELP_AREAS.map(area => (
            <label key={area} className="flex items-center gap-2 text-sm text-gray-200 cursor-pointer">
              <input type="checkbox" checked={answers.helpAreas.includes(area)} onChange={() => toggleArea(area)} className="accent-emerald-500" />
              {area}
            </label>
          ))}
        </div>
        {answers.helpAreas.includes('Outra') && (
          <input aria-label="Qual outra área?" className={`${input} mt-3`} required maxLength={200} placeholder="Qual outra área?" value={answers.helpAreaOther} onChange={e => set({ helpAreaOther: e.target.value })} />
        )}
      </Question>
      <Question number={5} title="Você tem interesse em fazer pesquisa?" hint="Pesquisa acadêmica sobre jogos.">
        <Options name="researchInterest" options={RESEARCH_OPTIONS} value={answers.researchInterest} onChange={v => set({ researchInterest: v })} />
      </Question>
      <Question number={6} title="Você participou de algum evento da LAJE?">
        <Options name="attendedEvent" options={EVENT_OPTIONS} value={answers.attendedEvent} onChange={v => set({ attendedEvent: v, eventDetails: '' })} />
        {answers.attendedEvent && (
          <div className="mt-4">
            <Field label={answers.attendedEvent === 'Não' ? 'Por que não?' : 'Quais? (opcional)'}>
              {text('eventDetails', answers.attendedEvent === 'Não' ? 'Por que não?' : 'Quais eventos?', answers.attendedEvent === 'Não')}
            </Field>
          </div>
        )}
      </Question>
      <Question number={7} title="Quanto tempo você pretende dedicar à liga em 2027?">
        <select aria-label="Quanto tempo você pretende dedicar à liga em 2027?" className={input} required value={answers.hours2027} onChange={e => set({ hours2027: e.target.value })}>
          <option value="">Selecione...</option>
          {HOURS_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      </Question>
      <Question number={8} title="Sugestões" hint="Opcional. Ideias, críticas, temas de eventos: vale tudo.">
        {text('suggestions', 'Sugestões', false)}
      </Question>

      {error && <p className="text-sm text-amber-300" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={`${btn.primary} px-5 py-2.5 text-sm`} type="submit" disabled={saving}>{saving ? 'Enviando…' : saved ? 'Salvar alterações' : 'Enviar respostas'}</button>
        {saved && <button className={`${btn.ghost} px-5 py-2.5 text-sm`} type="button" onClick={() => { setAnswers(saved); setError(''); setEditing(false); }}>Cancelar</button>}
      </div>
    </form>
  );
}

function AnswerList({ response: r }: { response: SurveyResponse }) {
  const items = [
    ['Expectativas para 2027', r.expectations],
    ['Já estuda', r.currentTopics],
    ['Quer aprender', r.learnTopics],
    ['Pode ajudar em', helpAreasText(r)],
    ['Interesse em pesquisa', r.researchInterest],
    ['Participou de evento', r.attendedEvent],
    [r.attendedEvent === 'Não' ? 'Por que não participou' : 'Quais eventos', r.eventDetails],
    ['Tempo para a liga em 2027', r.hours2027],
    ['Sugestões', r.suggestions],
  ];
  return (
    <dl className="grid gap-4 md:grid-cols-2">
      {items.filter(([, value]) => value).map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-gray-400">{label}</dt>
          <dd className="text-sm text-gray-100 whitespace-pre-line break-words mt-0.5">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Counts({ title, options, values }: { title: string; options: string[]; values: string[] }) {
  return (
    <div className={`${panel} p-4`}>
      <h4 className="text-sm font-bold text-white mb-3">{title}</h4>
      <ul className="space-y-1.5">
        {options.map(o => (
          <li key={o} className="flex justify-between gap-3 text-sm text-gray-300">
            <span>{o}</span><b className="text-white">{values.filter(v => v === o).length}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function SurveyResults({ user }: { user: User }) {
  const [rows, setRows] = useState<SurveyResponse[] | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    Promise.all([loadSurveyResponses(), loadActiveMemberEmails()])
      .then(([r, m]) => { setRows(r); setMembers(m); })
      .catch(err => { console.error('Falha ao carregar as respostas', err); setFailed(true); });
  }, []);

  if (failed) return <Empty>Não consegui carregar as respostas. Confira se as regras do Firestore foram publicadas.</Empty>;
  if (!rows) return <Loading />;

  const pending = members.filter(m => !rows.some(r => sameEmail(r.email, m)));

  const download = () => {
    const url = URL.createObjectURL(new Blob([surveyCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pesquisa-laje-2027.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-10">
      <div className="grid grid-cols-3 gap-4">
        <Stat label="Respostas" value={rows.length} tone="text-emerald-300" />
        <Stat label="Membros ativos" value={members.length} />
        <Stat label="Faltam responder" value={pending.length} />
      </div>

      <EmailNotice user={user} recipients={pending} />

      <section>
        <SectionTitle title="Respostas" actions={rows.length ? <button className={btn.ghost} onClick={download}><Download size={13} /> Baixar planilha</button> : undefined} />
        {!rows.length ? <Empty>Ninguém respondeu ainda.</Empty> : (
          <>
            <div className="grid gap-4 md:grid-cols-2 mb-6">
              <Counts title="Áreas em que podem ajudar" options={HELP_AREAS} values={rows.flatMap(r => r.helpAreas)} />
              <Counts title="Tempo para a liga em 2027" options={HOURS_OPTIONS} values={rows.map(r => r.hours2027)} />
              <Counts title="Interesse em pesquisa" options={RESEARCH_OPTIONS} values={rows.map(r => r.researchInterest)} />
              <Counts title="Participou de algum evento" options={EVENT_OPTIONS} values={rows.map(r => r.attendedEvent)} />
            </div>
            <div className="space-y-2">
              {rows.map(r => (
                <details key={r.uid} className={`${panel} p-4`}>
                  <summary className="cursor-pointer text-sm text-gray-100">
                    <b>{r.name}</b> <span className="text-gray-400">{r.email}</span>{' '}
                    <span className={`${chip} ${chipColor.gray} ml-1`}>{fmtDate(r.updatedAt)}</span>
                  </summary>
                  <div className="mt-4"><AnswerList response={r} /></div>
                </details>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function EmailNotice({ user, recipients }: { user: User; recipients: string[] }) {
  const [deadline, setDeadline] = useState('');
  const url = surveyUrl();
  const email = surveyEmail(url, deadline);
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const batches = Array.from({ length: Math.ceil(recipients.length / EMAIL_BATCH) }, (_, i) => recipients.slice(i * EMAIL_BATCH, (i + 1) * EMAIL_BATCH));

  const copy = (value: string, message: string) =>
    navigator.clipboard.writeText(value).then(() => toast.success(message)).catch(() => toast.error('Não consegui copiar.'));

  return (
    <section>
      <SectionTitle title="Avisar por e-mail" subtitle="Abre o Gmail com a mensagem pronta e os membros ativos que ainda não responderam em cópia oculta. Revise e clique em Enviar no Gmail. Use de novo mais tarde como lembrete." />
      {!recipients.length ? <Empty>Nenhum membro ativo pendente para avisar.</Empty> : (
        <div className={`${panel} p-5 space-y-4`}>
          {isLocal && <p className="text-sm text-amber-300" role="status">Você está na versão local: o link no e-mail só funciona neste computador. Abra o site publicado para avisar os membros.</p>}
          <div className="max-w-xs">
            <Field label="Prazo para responder (opcional)"><input type="date" className={input} value={deadline} onChange={e => setDeadline(e.target.value)} /></Field>
          </div>
          <div className="border border-[var(--color-ink-faint)] p-4 text-sm text-gray-300">
            <p className="font-bold text-white mb-2 break-words">{email.subject}</p>
            <p className="whitespace-pre-line break-words">{email.body}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {batches.map((batch, i) => (
              <a key={batch[0]} className={btn.primary} href={surveyGmailLink(user.email || '', batch, email)} target="_blank" rel="noopener noreferrer">
                <Mail size={13} /> Abrir no Gmail{batches.length > 1 ? ` (${i + 1} de ${batches.length})` : ''}: {batch.length} {batch.length === 1 ? 'pessoa' : 'pessoas'}
              </a>
            ))}
            <button className={btn.ghost} onClick={() => void copy(recipients.join(', '), 'E-mails copiados.')}><Copy size={13} /> Copiar e-mails</button>
            <button className={btn.ghost} onClick={() => void copy(`${email.subject}\n\n${email.body}`, 'Mensagem copiada.')}><Copy size={13} /> Copiar mensagem</button>
          </div>
          {batches.length > 1 && <p className="text-xs text-gray-400">São {batches.length} mensagens, com até {EMAIL_BATCH} pessoas cada. Envie todas.</p>}
        </div>
      )}
    </section>
  );
}
