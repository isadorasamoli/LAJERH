/**
 * Pesquisa LAJE 2027.
 *
 *   surveyResponses/{2027_uid}   uma resposta por pessoa   a própria pessoa lê, envia e edita; a diretoria lê todas
 *
 * A página fica em #pesquisa.
 */
import { User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { loadEvents, norm } from './portal';

export const SURVEY_ID = '2027';

export const OTHER = 'Outros';
export const RESEARCH_OPTIONS = ['Sim', 'Talvez', 'Não'];
export const EVENT_OPTIONS = ['Sim', 'Não'];
export const HOURS_OPTIONS = ['2h por semana', '4h por semana', '6h por semana', '8h por semana', '10h por semana', '12h ou mais por semana', 'Ainda não sei', 'Não pretendo continuar em 2027'];

const TOPICS = [
  'Unity', 'Godot', 'Unreal', 'GameMaker', 'Programação', 'Gestão de Projeto', 'Design de Mecânicas', 'Design de Personagens',
  'Ilustração', 'Pixel Art', 'Modelagem / Animação 3D', 'Composição Musical', 'VR/AR', 'Escrita Científica', 'Análise de Dados', 'IA',
];
/** Usadas quando o calendário ainda não tem eventos passados. */
const EVENT_TYPES = ['Game jam', 'Palestra', 'Oficina', 'Reunião geral', 'Mostra de jogos', OTHER];

/** Perguntas de marcar. As que têm "Outros" abrem um campo curto quando a pessoa marca essa opção. */
export const CHOICES = {
  expectations: ['Mentorias', 'Contato com o mercado de jogos', 'Palestras', 'Oportunidades de exibir os projetos', 'Mais projetos para participar', OTHER],
  currentTopics: [...TOPICS, OTHER, 'Nenhum ainda'],
  learnTopics: [...TOPICS, OTHER],
  helpAreas: ['Programação', 'Arte', 'Game Design', 'Som', 'Produção', 'Marketing', 'RH', OTHER],
  researchReason: ['Quero seguir carreira acadêmica', 'Quero publicar ou apresentar em eventos', 'Já tenho um tema em mente', 'Quero conhecer como funciona', 'Conta para o currículo ou horas complementares', 'Não sei se terei tempo', 'Não sei por onde começar', OTHER],
  events: EVENT_TYPES,
  noEventReason: ['O horário não dava', 'Não fiquei sabendo', 'Falta de tempo', 'Distância ou transporte', 'Os temas não me interessaram', 'Não conhecia ninguém', 'Entrei há pouco tempo', OTHER],
  activities: ['Participei de um jogo ou projeto', 'Ajudei com uma tarefa avulsa', 'Ajudei na organização da liga', 'Ajudei na divulgação', 'Fui para a confra', 'Participei das reuniões', OTHER, 'Nada ainda'],
};
export type ChoiceKey = keyof typeof CHOICES;
export const CHOICE_KEYS = Object.keys(CHOICES) as ChoiceKey[];

/** Opções que não combinam com nenhuma outra da mesma pergunta. */
const EXCLUSIVE = ['Nenhum ainda', 'Nada ainda'];

export function toggleChoice(values: string[], option: string) {
  if (values.includes(option)) return values.filter(v => v !== option);
  if (EXCLUSIVE.includes(option)) return [option];
  return [...values.filter(v => !EXCLUSIVE.includes(v)), option];
}

export interface SurveyAnswers {
  choices: Record<ChoiceKey, string[]>;
  /** O que a pessoa escreveu ao marcar "Outros" em cada pergunta. */
  others: Record<ChoiceKey, string>;
  researchInterest: string;
  attendedEvent: string;
  hours2027: string;
  suggestions: string;
}

export interface SurveyResponse extends SurveyAnswers {
  surveyId: string;
  uid: string;
  email: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

const forEachChoice = <T,>(value: (key: ChoiceKey) => T) =>
  Object.fromEntries(CHOICE_KEYS.map(key => [key, value(key)])) as Record<ChoiceKey, T>;

export const EMPTY_ANSWERS: SurveyAnswers = {
  choices: forEachChoice(() => [] as string[]),
  others: forEachChoice(() => ''),
  researchInterest: '',
  attendedEvent: '',
  hours2027: '',
  suggestions: '',
};
const responseRef = (uid: string) => doc(db, 'surveyResponses', `${SURVEY_ID}_${uid}`);

export const surveyUrl = () => `${window.location.origin}${window.location.pathname}#pesquisa`;

/** Lê o formato atual e o das primeiras versões, em que quase tudo era texto livre (vira "Outros"). */
function parseResponse(data: any): SurveyResponse {
  const base = {
    surveyId: SURVEY_ID, uid: data.uid, email: data.email || '', name: data.name || '',
    researchInterest: data.researchInterest || '', attendedEvent: data.attendedEvent || '',
    hours2027: data.hours2027 || '', suggestions: data.suggestions || '',
    createdAt: data.createdAt, updatedAt: data.updatedAt,
  };
  if (data.choices) {
    return { ...base, choices: forEachChoice(k => data.choices[k] || []), others: forEachChoice(k => data.others?.[k] || '') };
  }
  const oldText: Partial<Record<ChoiceKey, string>> = {
    expectations: data.expectations,
    currentTopics: data.currentTopics,
    learnTopics: data.learnTopics,
    helpAreas: data.helpAreaOther,
    researchReason: data.researchReason,
    events: data.attendedEvent === 'Sim' ? data.eventDetails : '',
    noEventReason: data.attendedEvent === 'Não' ? data.eventDetails : '',
    activities: data.otherActivities,
  };
  const oldChoices: Partial<Record<ChoiceKey, string[]>> = {
    expectations: data.expectationOptions,
    helpAreas: (data.helpAreas || []).map((a: string) => (a === 'Outra' ? OTHER : a)),
  };
  return {
    ...base,
    choices: forEachChoice(k => Array.from(new Set([...(oldChoices[k] || []), ...(oldText[k] ? [OTHER] : [])]))),
    others: forEachChoice(k => oldText[k] || ''),
  };
}

/** Perguntas que dependem de outra resposta só contam quando ela pede. */
export function isChoiceVisible(key: ChoiceKey, a: SurveyAnswers) {
  if (key === 'researchReason') return a.researchInterest === 'Sim' || a.researchInterest === 'Talvez';
  if (key === 'events') return a.attendedEvent === 'Sim';
  if (key === 'noEventReason') return a.attendedEvent === 'Não';
  return true;
}

/** Nomes dos eventos que já aconteceram no calendário, do mais recente ao mais antigo. */
export async function loadEventOptions(): Promise<string[]> {
  const past = (await loadEvents()).filter(e => e.title?.trim() && new Date(e.date).getTime() <= Date.now()).reverse();
  const titles = Array.from(new Map(past.map(e => [norm(e.title), e.title.trim()])).values()).slice(0, 15);
  return titles.length ? [...titles.filter(t => t !== OTHER), OTHER] : EVENT_TYPES;
}
export async function loadMySurvey(user: User): Promise<SurveyResponse | null> {
  const snap = await getDoc(responseRef(user.uid));
  return snap.exists() ? parseResponse(snap.data()) : null;
}

export async function saveMySurvey(user: User, name: string, answers: SurveyAnswers, previous: SurveyResponse | null) {
  const now = Date.now();
  const data: SurveyResponse = {
    surveyId: SURVEY_ID,
    uid: user.uid,
    email: user.email || '',
    name: name.trim().slice(0, 255),
    choices: forEachChoice(k => (isChoiceVisible(k, answers) ? answers.choices[k] : [])),
    others: forEachChoice(k => (isChoiceVisible(k, answers) && answers.choices[k].includes(OTHER) ? answers.others[k].trim() : '')),
    researchInterest: answers.researchInterest,
    attendedEvent: answers.attendedEvent,
    hours2027: answers.hours2027,
    suggestions: answers.suggestions.trim(),    createdAt: previous?.createdAt || now,
    updatedAt: now,
  };
  await setDoc(responseRef(user.uid), data);
  return data;
}

/** Só a diretoria consegue ler todas. */
export async function loadSurveyResponses(): Promise<SurveyResponse[]> {
  const snap = await getDocs(query(collection(db, 'surveyResponses'), where('surveyId', '==', SURVEY_ID)));
  return snap.docs.map(d => parseResponse(d.data())).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** E-mails dos membros ativos do Formulário RH, sem repetição. */
export async function loadActiveMemberEmails(): Promise<string[]> {
  const snap = await getDocs(collection(db, 'responses'));
  const emails = snap.docs
    .map(d => d.data())
    .filter(d => d.status !== 'Ex-membro')
    .map(d => norm(d.email))
    .filter(e => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(e));
  return Array.from(new Set(emails)).sort();
}

export const choiceText = (r: SurveyAnswers, key: ChoiceKey) =>
  r.choices[key].map(o => (o === OTHER && r.others[key] ? `${OTHER}: ${r.others[key]}` : o)).join(', ');
/** Planilha com separador ";" e BOM, para o Excel em português abrir direto. */
export function toCsv(lines: string[][]) {
  const cell = (value: string) => {
    // Texto que começa com estes sinais seria executado como fórmula pela planilha.
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return `﻿${lines.map(line => line.map(cell).join(';')).join('\r\n')}`;
}

export function surveyCsv(rows: SurveyResponse[]) {
  const header = ['Nome', 'E-mail', 'Expectativas para 2027', 'Já estuda', 'Quer aprender', 'Áreas em que pode ajudar', 'Interesse em pesquisa', 'Justificativa (pesquisa)', 'Participou de evento', 'Quais eventos', 'Por que não participou', 'O que fez além dos eventos', 'Tempo em 2027', 'Sugestões', 'Respondido em'];
  const body = rows.map(r => [
    r.name, r.email, choiceText(r, 'expectations'), choiceText(r, 'currentTopics'), choiceText(r, 'learnTopics'), choiceText(r, 'helpAreas'),
    r.researchInterest, choiceText(r, 'researchReason'), r.attendedEvent, choiceText(r, 'events'), choiceText(r, 'noEventReason'),
    choiceText(r, 'activities'), r.hours2027, r.suggestions, new Date(r.updatedAt).toLocaleString('pt-BR'),
  ]);
  return toCsv([header, ...body]);
}

/** O Gmail recusa links muito longos, então os destinatários vão em lotes. */
export const EMAIL_BATCH = 40;

export function surveyEmail(url: string, deadline: string) {
  const date = deadline ? new Date(`${deadline}T12:00:00`).toLocaleDateString('pt-BR') : '';
  return {
    subject: '[LAJE] Pesquisa 2027: queremos ouvir você!',
    body: `Olá, membros da LAJE!\n\n` +
      `Estamos planejando 2027 e queremos saber o que você espera da liga. Preparamos uma pesquisa rápida no portal, quase toda de marcar, sobre:\n\n` +
      `• suas expectativas para 2027;\n` +
      `• o que você já estuda e o que quer aprender;\n` +
      `• as áreas em que pode ajudar e o interesse em pesquisa;\n` +
      `• a participação na liga e o tempo que pretende dedicar;\n` +
      `• suas sugestões.\n\n` +
      `Responda aqui (entre com a sua conta Google):\n${url}\n\n` +
      (date ? `Prazo para responder: ${date}.\n\n` : '') +
      `Você pode voltar e alterar suas respostas quando quiser.\n\n` +
      `Obrigado por construir a LAJE com a gente!\n\n` +
      `— Liga Acadêmica de Jogos Eletrônicos (LAJE)`,
  };
}

/** Abre o Gmail com a mensagem pronta; os membros vão em cópia oculta. */
export function surveyGmailLink(to: string, bcc: string[], email: { subject: string; body: string }) {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&bcc=${encodeURIComponent(bcc.join(','))}` +
    `&su=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`;
}
