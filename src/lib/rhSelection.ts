/**
 * Processo seletivo do RH.
 *
 *   rhSelection/{PSEL_ID}                 { open, deadlineAt }     todos leem; só a diretoria muda
 *   rhApplications/{PSEL_ID}_{uid}        inscrição                a pessoa cria e edita a própria até o prazo
 *   rhReviews/{applicationId}_{uid}       notas de um avaliador    só a diretoria; cada um grava a sua
 *   rhStages/{applicationId}              etapa da pessoa          só a diretoria
 *
 * As notas e a etapa ficam separadas da inscrição para a pessoa candidata não conseguir lê-las.
 * Para um processo novo, mude PSEL_ID: as inscrições antigas continuam guardadas.
 */
import { User } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import type { ProjectItem, TaskItem } from './projects';
import { fmtDate, isDone, isInProject, isMine, loadProjects, loadTasks, sameEmail } from './portal';
import { toCsv } from './survey';

export const PSEL_ID = 'rh-2027';
export const PSEL_NAME = 'Processo seletivo do RH 2027';

// ---------------------------------------------------------------- inscrição

export const TIME_OPTIONS = ['Ainda não faço parte', 'Menos de 6 meses', 'De 6 meses a 1 ano', 'Mais de 1 ano'];
export const HOURS_OPTIONS = ['Até 2h por semana', '3h a 4h por semana', '5h a 6h por semana', '7h ou mais por semana'];
export const AREAS = [
  'Recrutamento e seleção', 'Acolhimento de novos membros', 'Acompanhamento dos membros', 'Eventos e integração',
  'Mediação de conflitos', 'Comunicação interna', 'Planilhas e organização', 'Portal da LAJE',
];
const NO_EXPERIENCE = 'Nenhuma ainda';
export const EXPERIENCES = [
  'Já atuei com RH ou gestão de pessoas', 'Já organizei eventos', 'Já liderei uma equipe', 'Já fiz monitoria ou mentoria',
  'Já trabalhei com atendimento', 'Uso bem planilhas', NO_EXPERIENCE,
];
export const TEXT_MAX = 1000;

export interface Answers {
  contact: string;
  memberSince: string;
  hours: string;
  areas: string[];
  experiences: string[];
  motivation: string;
  caseLate: string;
  caseConflict: string;
  extra: string;
}
export interface Application extends Answers {
  id: string; pselId: string; uid: string; email: string; name: string; createdAt: number; updatedAt: number;
}

export const EMPTY_ANSWERS: Answers = {
  contact: '', memberSince: '', hours: '', areas: [], experiences: [], motivation: '', caseLate: '', caseConflict: '', extra: '',
};

export const TEXT_QUESTIONS: Array<{ key: 'motivation' | 'caseLate' | 'caseConflict' | 'extra'; title: string; hint: string; optional?: boolean }> = [
  { key: 'motivation', title: 'Por que você quer entrar no RH da LAJE?', hint: 'Conte o que te atrai e o que você gostaria de melhorar na liga.' },
  { key: 'caseLate', title: 'Uma pessoa do time sumiu e a tarefa dela está atrasada. O que você faz?', hint: 'Não existe resposta certa. Queremos ver como você pensa.' },
  { key: 'caseConflict', title: 'Duas pessoas brigaram e cada uma te procurou em particular. Como você age?', hint: 'Explique o que faria primeiro e o que faria com o que te contaram.' },
  { key: 'extra', title: 'Quer contar mais alguma coisa?', hint: 'Opcional. Uma experiência, uma ideia ou algo que devemos saber.', optional: true },
];

/** "Nenhuma ainda" não combina com as outras opções. */
export function toggleExperience(list: string[], option: string) {
  if (list.includes(option)) return list.filter(o => o !== option);
  return option === NO_EXPERIENCE ? [option] : [...list.filter(o => o !== NO_EXPERIENCE), option];
}

/** Devolve o que falta preencher, ou '' se estiver tudo certo. */
export function missingAnswer(a: Answers) {
  if (!a.contact.trim()) return 'Informe um contato.';
  if (!a.memberSince) return 'Marque há quanto tempo você está na LAJE.';
  if (!a.hours) return 'Marque quanto tempo você tem por semana.';
  if (!a.areas.length) return 'Marque pelo menos uma área do RH.';
  if (!a.experiences.length) return 'Marque suas experiências ou "Nenhuma ainda".';
  const text = TEXT_QUESTIONS.find(q => !q.optional && !a[q.key].trim());
  return text ? `Responda: "${text.title}"` : '';
}

const applicationId = (uid: string) => `${PSEL_ID}_${uid}`;

export async function loadMyApplication(user: User): Promise<Application | null> {
  const snap = await getDoc(doc(db, 'rhApplications', applicationId(user.uid)));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Application, 'id'>) }) : null;
}

export async function saveApplication(user: User, name: string, a: Answers, previous: Application | null): Promise<Application> {
  const now = Date.now();
  const data: Omit<Application, 'id'> = {
    pselId: PSEL_ID, uid: user.uid, email: (user.email || '').toLowerCase(), name: name.trim().slice(0, 120),
    contact: a.contact.trim(), memberSince: a.memberSince, hours: a.hours, areas: a.areas, experiences: a.experiences,
    motivation: a.motivation.trim(), caseLate: a.caseLate.trim(), caseConflict: a.caseConflict.trim(), extra: a.extra.trim(),
    createdAt: previous?.createdAt || now, updatedAt: now,
  };
  await setDoc(doc(db, 'rhApplications', applicationId(user.uid)), data);
  return { id: applicationId(user.uid), ...data };
}

export const withdrawApplication = (user: User) => deleteDoc(doc(db, 'rhApplications', applicationId(user.uid)));

// ---------------------------------------------------------------- abrir e fechar

export interface PselConfig { open: boolean; deadlineAt: number }

export async function loadConfig(): Promise<PselConfig> {
  const snap = await getDoc(doc(db, 'rhSelection', PSEL_ID));
  return snap.exists() ? (snap.data() as PselConfig) : { open: false, deadlineAt: 0 };
}
export const saveConfig = (config: PselConfig) => setDoc(doc(db, 'rhSelection', PSEL_ID), config);
export const isOpen = (c: PselConfig | null) => !!c && c.open && Date.now() <= c.deadlineAt;
/** "2027-02-10" vira o fim desse dia no horário de Recife. */
export const endOfDay = (date: string) => new Date(`${date}T23:59:59-03:00`).getTime();

// ---------------------------------------------------------------- avaliação

export type CriterionId = 'motivation' | 'empathy' | 'communication' | 'organization' | 'ethics';
export const CRITERIA: Array<{ id: CriterionId; label: string; look: string; ask: string }> = [
  { id: 'motivation', label: 'Motivação', look: 'Sabe por que quer o RH e pensa na liga, não só no certificado.', ask: 'O que você mudaria primeiro na experiência de quem entra na LAJE?' },
  { id: 'empathy', label: 'Empatia', look: 'Procura entender a pessoa antes de cobrar ou julgar.', ask: 'Conte uma vez em que você ajudou alguém que estava desanimado com um grupo.' },
  { id: 'communication', label: 'Comunicação', look: 'Explica com clareza e respeito, sem enrolar.', ask: 'Como você daria uma notícia ruim para um membro?' },
  { id: 'organization', label: 'Organização', look: 'Propõe passos concretos, com prazo e acompanhamento.', ask: 'Como você se organiza quando a faculdade aperta e há tarefas da liga?' },
  { id: 'ethics', label: 'Sigilo e postura', look: 'Protege o que foi contado em particular e não toma partido.', ask: 'Um amigo seu quer saber o que outro membro te contou no RH. O que você responde?' },
];
export type Scores = Record<CriterionId, number>;
export interface Review { id: string; applicationId: string; reviewerUid: string; reviewerName: string; scores: Scores; notes: string; updatedAt: number }

export type Stage = 'analise' | 'entrevista' | 'aprovado' | 'espera' | 'nao';
export const STAGES: Array<{ id: Stage; label: string }> = [
  { id: 'analise', label: 'Em análise' }, { id: 'entrevista', label: 'Entrevista' }, { id: 'aprovado', label: 'Aprovado' },
  { id: 'espera', label: 'Lista de espera' }, { id: 'nao', label: 'Não aprovado' },
];
export const stageLabel = (s: Stage) => STAGES.find(x => x.id === s)?.label || 'Em análise';

export async function saveReview(user: User, app: Application, scores: Scores, notes: string): Promise<Review> {
  const id = `${app.id}_${user.uid}`;
  const data = {
    applicationId: app.id, reviewerUid: user.uid, reviewerName: (user.displayName || user.email || 'Diretoria').slice(0, 120),
    scores, notes: notes.trim().slice(0, 2000), updatedAt: Date.now(),
  };
  await setDoc(doc(db, 'rhReviews', id), data);
  return { id, ...data };
}

export const saveStage = (app: Application, stage: Stage, user: User) =>
  setDoc(doc(db, 'rhStages', app.id), { stage, updatedBy: user.uid, updatedAt: Date.now() });

/** O que a pessoa já fez no portal. É contexto para a conversa e não entra na nota. */
export interface Involvement { projects: number; tasks: number; events: number }

export interface Candidate {
  app: Application;
  stage: Stage;
  reviews: Review[];
  /** Média geral de 1 a 5, ou null sem avaliações. */
  average: number | null;
  byCriterion: Record<CriterionId, number | null>;
  /** Avaliadores discordam bastante: vale conversar antes de decidir. */
  divergent: boolean;
  involvement: Involvement;
}

export const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);
const reviewMean = (r: Review) => mean(CRITERIA.map(c => r.scores[c.id])) || 0;

export function summarize(app: Application, reviews: Review[], stage: Stage, involvement: Involvement): Candidate {
  const means = reviews.map(reviewMean);
  return {
    app, stage, reviews, involvement,
    average: mean(means),
    byCriterion: Object.fromEntries(CRITERIA.map(c => [c.id, mean(reviews.map(r => r.scores[c.id]))])) as Candidate['byCriterion'],
    divergent: means.length > 1 && Math.max(...means) - Math.min(...means) >= 1.5,
  };
}

/** Leitura rápida da nota. Com uma avaliação só, ainda não dá para concluir nada. */
export function reading(c: Candidate): { label: string; tone: 'gray' | 'green' | 'blue' | 'amber' } {
  if (c.average === null) return { label: 'Sem avaliação', tone: 'gray' };
  if (c.reviews.length < 2) return { label: 'Falta 2ª avaliação', tone: 'gray' };
  if (c.divergent) return { label: 'Opiniões divergentes', tone: 'amber' };
  if (c.average >= 4) return { label: 'Destaque', tone: 'green' };
  if (c.average >= 3) return { label: 'Promissor', tone: 'blue' };
  return { label: 'Abaixo do esperado', tone: 'amber' };
}

/** Só diretoria. */
export async function loadCandidates(): Promise<Candidate[]> {
  const [apps, reviews, stages, tasks, projects, attendance] = await Promise.all([
    getDocs(query(collection(db, 'rhApplications'), where('pselId', '==', PSEL_ID)))
      .then(s => s.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Application, 'id'>) }))),
    getDocs(collection(db, 'rhReviews')).then(s => s.docs.map(d => ({ id: d.id, ...(d.data() as Omit<Review, 'id'>) }))),
    getDocs(collection(db, 'rhStages')).then(s => new Map(s.docs.map(d => [d.id, d.data().stage as Stage]))),
    loadTasks().catch(() => [] as TaskItem[]),
    loadProjects().catch(() => [] as ProjectItem[]),
    getDocs(collection(db, 'attendance')).then(s => s.docs.map(d => d.data())).catch(() => []),
  ]);
  return apps.map(app => {
    const person = { uid: app.uid, email: app.email, displayName: app.name } as User;
    return summarize(app, reviews.filter(r => r.applicationId === app.id), stages.get(app.id) || 'analise', {
      projects: projects.filter(p => isInProject(p, person, app.name)).length,
      tasks: tasks.filter(t => isMine(t, person) && isDone(t)).length,
      events: attendance.filter(a => a.uid === app.uid || sameEmail(a.email, app.email)).length,
    });
  });
}

const score = (n: number | null) => (n === null ? '' : n.toFixed(1).replace('.', ','));
export const fmtScore = (n: number | null) => score(n) || '—';

export function candidatesCsv(list: Candidate[]) {
  return toCsv([
    ['Nome', 'E-mail', 'Contato', 'Etapa', 'Média', 'Avaliações', ...CRITERIA.map(c => c.label), 'Leitura', 'Tempo na LAJE', 'Disponibilidade',
      'Áreas', 'Experiências', 'Projetos', 'Tarefas entregues', 'Eventos', ...TEXT_QUESTIONS.map(q => q.title), 'Observações da diretoria', 'Inscrição'],
    ...list.map(c => [
      c.app.name, c.app.email, c.app.contact, stageLabel(c.stage), score(c.average), String(c.reviews.length),
      ...CRITERIA.map(k => score(c.byCriterion[k.id])), reading(c).label, c.app.memberSince, c.app.hours,
      c.app.areas.join(', '), c.app.experiences.join(', '), String(c.involvement.projects), String(c.involvement.tasks), String(c.involvement.events),
      ...TEXT_QUESTIONS.map(q => c.app[q.key]), c.reviews.filter(r => r.notes).map(r => `${r.reviewerName}: ${r.notes}`).join('\n'), fmtDate(c.app.createdAt),
    ]),
  ]);
}

/** Rascunho do e-mail para a etapa. Nada é enviado sozinho: abre no Gmail para revisar. */
export function stageEmail(c: Candidate): { subject: string; body: string } | null {
  const hi = `Olá, ${c.app.name.split(' ')[0]}!\n\n`;
  const bye = '\n\nAbraços,\nRH da LAJE';
  const subject = `${PSEL_NAME} da LAJE`;
  if (c.stage === 'entrevista') return { subject: `${subject}: entrevista`, body: `${hi}Gostamos da sua inscrição e queremos conversar com você.\n\nQuais dias e horários funcionam melhor nesta semana? A conversa dura cerca de 20 minutos.${bye}` };
  if (c.stage === 'aprovado') return { subject: `${subject}: resultado`, body: `${hi}Temos uma ótima notícia: você foi aprovado(a) para o RH da LAJE!\n\nEm breve vamos te chamar para combinar os primeiros passos.${bye}` };
  if (c.stage === 'espera') return { subject: `${subject}: resultado`, body: `${hi}Obrigado por participar do processo. Você ficou na lista de espera: se abrir uma vaga, entraremos em contato.${bye}` };
  if (c.stage === 'nao') return { subject: `${subject}: resultado`, body: `${hi}Obrigado pelo tempo e pelo cuidado que você dedicou ao processo. Desta vez, não vamos seguir com a sua inscrição.\n\nSe quiser, podemos te dar um retorno sobre a sua participação. Esperamos te ver nos próximos eventos e projetos da liga!${bye}` };
  return null;
}
