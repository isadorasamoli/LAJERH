import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { CheckCircle2, Send, Trash2, Users } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { fmtDate, loadMyProfile } from '../lib/portal';
import {
  AREAS, Answers, Application, EMPTY_ANSWERS, EXPERIENCES, HOURS_OPTIONS, PSEL_NAME, PselConfig, TEXT_MAX, TEXT_QUESTIONS, TIME_OPTIONS,
  isOpen, loadConfig, loadMyApplication, missingAnswer, saveApplication, toggleExperience, withdrawApplication,
} from '../lib/rhSelection';
import { Empty, Loading, PageHeader, btn, input, panel } from './PortalUI';
import RhPanorama from './RhPanorama';

export default function RhSelection({ user, isAdmin }: { user: User; isAdmin: boolean }) {
  const [view, setView] = useState<'form' | 'panorama'>(isAdmin ? 'panorama' : 'form');
  const [config, setConfig] = useState<PselConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    loadConfig().then(setConfig).catch(err => { console.error('Falha ao carregar o processo seletivo', err); setFailed(true); });
  }, []);

  return (
    <div className="w-full max-w-6xl mx-auto pb-16 text-left">
      <PageHeader
        icon={<Users size={26} />}
        title={PSEL_NAME}
        subtitle="Ajude a cuidar das pessoas que fazem a LAJE acontecer"
        actions={isAdmin ? <>
          <button className={view === 'panorama' ? btn.soft : btn.ghost} aria-pressed={view === 'panorama'} onClick={() => setView('panorama')}>Panorama</button>
          <button className={view === 'form' ? btn.soft : btn.ghost} aria-pressed={view === 'form'} onClick={() => setView('form')}>Ver inscrição</button>
        </> : undefined}
      />
      {failed ? <Empty>Não consegui carregar o processo seletivo. Tente de novo mais tarde{isAdmin ? ' e confira se as regras do Firestore foram publicadas' : ''}.</Empty>
        : !config ? <Loading />
        : view === 'panorama' && isAdmin ? <RhPanorama user={user} config={config} onConfig={setConfig} />
        : <ApplicationForm user={user} config={config} isAdmin={isAdmin} />}
    </div>
  );
}

function Question({ title, hint, wide, children }: { title: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <fieldset className={`${panel} p-5 min-w-0 ${wide ? 'lg:col-span-2' : ''}`}>
      <legend className="sr-only">{title}</legend>
      <div aria-hidden="true" className="text-sm font-bold text-white">{title}</div>
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
      <div className="mt-3">{children}</div>
    </fieldset>
  );
}

function Choices({ name, options, value, multiple, onPick }: { name: string; options: string[]; value: string[]; multiple?: boolean; onPick: (o: string) => void }) {
  return (
    <div className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
      {options.map(o => (
        <label key={o} className="flex items-start gap-2 text-sm text-gray-200 cursor-pointer min-w-0">
          <input type={multiple ? 'checkbox' : 'radio'} name={name} checked={value.includes(o)} onChange={() => onPick(o)} className="accent-emerald-500 mt-1 shrink-0" />
          <span className="min-w-0 break-words">{o}</span>
        </label>
      ))}
    </div>
  );
}

function ApplicationForm({ user, config, isAdmin }: { user: User; config: PselConfig; isAdmin: boolean }) {
  const [saved, setSaved] = useState<Application | null>(null);
  const [answers, setAnswers] = useState<Answers>(EMPTY_ANSWERS);
  const [name, setName] = useState(user.displayName || user.email?.split('@')[0] || 'Candidato');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editing, setEditing] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const open = isOpen(config);

  useEffect(() => {
    loadMyProfile(user).then(p => { if (p?.name) setName(p.name); }).catch(() => undefined);
    loadMyApplication(user).then(a => {
      if (a) { setSaved(a); setAnswers(a); setEditing(false); }
      setStatus('ready');
    }).catch(err => { console.error('Falha ao carregar a inscrição', err); setStatus('error'); });
  }, [user]);

  const set = (patch: Partial<Answers>) => setAnswers(prev => ({ ...prev, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const missing = missingAnswer(answers);
    setError(missing);
    if (missing) return;
    setSaving(true);
    try {
      setSaved(await saveApplication(user, name, answers, saved));
      setEditing(false);
      toast.success(saved ? 'Inscrição atualizada!' : 'Inscrição enviada!');
    } catch (err) {
      console.error('Falha ao enviar a inscrição', err);
      setError('Não consegui enviar. Confira se o prazo não acabou e tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  const withdraw = async () => {
    if (!window.confirm('Retirar a sua inscrição? Suas respostas serão apagadas.')) return;
    try {
      await withdrawApplication(user);
      setSaved(null); setAnswers(EMPTY_ANSWERS); setEditing(true);
      toast.success('Inscrição retirada.');
    } catch (err) {
      console.error(err);
      toast.error('Não consegui retirar a inscrição.');
    }
  };

  if (status === 'loading') return <Loading />;
  if (status === 'error') return <Empty>Não consegui carregar a sua inscrição. Atualize a página e tente de novo.</Empty>;

  if (saved && !editing) {
    return (
      <section className={`${panel} p-6`}>
        <div className="flex items-center gap-3 text-white font-bold"><CheckCircle2 className="text-emerald-400 shrink-0" size={22} /> Sua inscrição foi recebida!</div>
        <p className="mt-2 text-sm text-gray-300">
          Enviada em {fmtDate(saved.createdAt)}. A diretoria vai ler as respostas e entrar em contato por e-mail ou por {saved.contact}.
        </p>
        {open ? (
          <div className="mt-5 flex flex-wrap gap-2">
            <button className={btn.soft} onClick={() => setEditing(true)}>Alterar respostas</button>
            <button className={btn.danger} onClick={() => void withdraw()}><Trash2 size={13} /> Retirar inscrição</button>
          </div>
        ) : <p className="mt-3 text-xs text-gray-400">As inscrições já encerraram, então as respostas não podem mais ser alteradas.</p>}
      </section>
    );
  }

  if (!open && !isAdmin) return <Empty>As inscrições para o RH estão fechadas no momento. Quando abrirem, aparece um aviso no seu painel.</Empty>;

  return (
    <form onSubmit={e => void submit(e)} className="grid gap-5 lg:grid-cols-2">
      <div className="lg:col-span-2 text-sm text-gray-400 space-y-1">
        {open
          ? <p>Inscrições até <b className="text-gray-100">{fmtDate(config.deadlineAt)}</b>. Leva uns 10 minutos, e você pode alterar as respostas até o prazo.</p>
          : <p className="text-amber-300">Prévia para a diretoria: as inscrições estão fechadas, então o envio está desligado.</p>}
        <p>Só a diretoria lê as suas respostas, e elas são usadas apenas neste processo. Não é preciso ter experiência.</p>
      </div>

      <Question title="Qual o melhor contato?" hint="Discord ou WhatsApp, para combinarmos a conversa.">
        <input className={input} aria-label="Contato" maxLength={120} value={answers.contact} onChange={e => set({ contact: e.target.value })} placeholder="Ex.: Discord: fulano" />
      </Question>
      <Question title="Há quanto tempo você está na LAJE?">
        <Choices name="memberSince" options={TIME_OPTIONS} value={[answers.memberSince]} onPick={o => set({ memberSince: o })} />
      </Question>
      <Question title="Quanto tempo você consegue dedicar ao RH?">
        <Choices name="hours" options={HOURS_OPTIONS} value={[answers.hours]} onPick={o => set({ hours: o })} />
      </Question>
      <Question title="O que você já fez?" hint="Marque tudo o que valer.">
        <Choices multiple name="experiences" options={EXPERIENCES} value={answers.experiences} onPick={o => set({ experiences: toggleExperience(answers.experiences, o) })} />
      </Question>
      <Question wide title="Em quais áreas do RH você gostaria de atuar?" hint="Marque uma ou mais.">
        <Choices multiple name="areas" options={AREAS} value={answers.areas} onPick={o => set({ areas: answers.areas.includes(o) ? answers.areas.filter(x => x !== o) : [...answers.areas, o] })} />
      </Question>
      {TEXT_QUESTIONS.map(q => (
        <Question key={q.key} title={q.title} hint={q.hint}>
          <textarea className={`${input} resize-y`} aria-label={q.title} rows={5} maxLength={TEXT_MAX} value={answers[q.key]} onChange={e => set({ [q.key]: e.target.value })} />
          <div className="text-right text-xs text-gray-500">{answers[q.key].length}/{TEXT_MAX}</div>
        </Question>
      ))}

      {error && <p role="alert" className="text-sm text-amber-300 lg:col-span-2">{error}</p>}
      <div className="flex flex-wrap gap-2 lg:col-span-2">
        <button className={`${btn.primary} px-5 py-2.5`} disabled={saving || !open}><Send size={13} /> {saving ? 'Enviando…' : saved ? 'Salvar alterações' : 'Enviar inscrição'}</button>
        {saved && <button type="button" className={btn.ghost} onClick={() => { setAnswers(saved); setError(''); setEditing(false); }}>Cancelar</button>}
      </div>
    </form>
  );
}
