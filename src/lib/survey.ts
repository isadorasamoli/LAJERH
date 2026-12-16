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
import { norm } from './portal';

export const SURVEY_ID = '2027';

export const HELP_AREAS = ['Programação', 'Arte', 'Game Design', 'Som', 'Produção', 'Marketing', 'RH', 'Outra'];
export const RESEARCH_OPTIONS = ['Sim', 'Talvez', 'Não'];
export const EVENT_OPTIONS = ['Sim', 'Não'];
export const HOURS_OPTIONS = ['2h por semana', '4h por semana', '6h por semana', '8h por semana', '10h por semana', '12h ou mais por semana', 'Ainda não sei', 'Não pretendo continuar em 2027'];

export interface SurveyAnswers {
  expectations: string;
  currentTopics: string;
  learnTopics: string;
  helpAreas: string[];
  helpAreaOther: string;
  researchInterest: string;
  attendedEvent: string;
  eventDetails: string;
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

export const EMPTY_ANSWERS: SurveyAnswers = {
  expectations: '',
  currentTopics: '',
  learnTopics: '',
  helpAreas: [],
  helpAreaOther: '',
  researchInterest: '',
  attendedEvent: '',
  eventDetails: '',
  hours2027: '',
  suggestions: '',
};

const responseRef = (uid: string) => doc(db, 'surveyResponses', `${SURVEY_ID}_${uid}`);

export const surveyUrl = () => `${window.location.origin}${window.location.pathname}#pesquisa`;

export async function loadMySurvey(user: User): Promise<SurveyResponse | null> {
  const snap = await getDoc(responseRef(user.uid));
  return snap.exists() ? (snap.data() as SurveyResponse) : null;
}

export async function saveMySurvey(user: User, name: string, answers: SurveyAnswers, previous: SurveyResponse | null) {
  const now = Date.now();
  const data: SurveyResponse = {
    surveyId: SURVEY_ID,
    uid: user.uid,
    email: user.email || '',
    name: name.trim().slice(0, 255),
    expectations: answers.expectations.trim(),
    currentTopics: answers.currentTopics.trim(),
    learnTopics: answers.learnTopics.trim(),
    helpAreas: answers.helpAreas,
    helpAreaOther: answers.helpAreas.includes('Outra') ? answers.helpAreaOther.trim() : '',
    researchInterest: answers.researchInterest,
    attendedEvent: answers.attendedEvent,
    eventDetails: answers.eventDetails.trim(),
    hours2027: answers.hours2027,
    suggestions: answers.suggestions.trim(),
    createdAt: previous?.createdAt || now,
    updatedAt: now,
  };
  await setDoc(responseRef(user.uid), data);
  return data;
}

/** Só a diretoria consegue ler todas. */
export async function loadSurveyResponses(): Promise<SurveyResponse[]> {
  const snap = await getDocs(query(collection(db, 'surveyResponses'), where('surveyId', '==', SURVEY_ID)));
  return snap.docs.map(d => d.data() as SurveyResponse).sort((a, b) => b.updatedAt - a.updatedAt);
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

export const helpAreasText = (r: SurveyAnswers) =>
  r.helpAreas.map(a => (a === 'Outra' && r.helpAreaOther ? `Outra: ${r.helpAreaOther}` : a)).join(', ');

/** Planilha com separador ";" e BOM, para o Excel em português abrir direto. */
export function surveyCsv(rows: SurveyResponse[]) {
  const cell = (value: string) => {
    // Texto que começa com estes sinais seria executado como fórmula pela planilha.
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const header = ['Nome', 'E-mail', 'Expectativas para 2027', 'Já estuda', 'Quer aprender', 'Áreas em que pode ajudar', 'Interesse em pesquisa', 'Participou de evento', 'Quais eventos / por que não', 'Tempo em 2027', 'Sugestões', 'Respondido em'];
  const body = rows.map(r => [
    r.name, r.email, r.expectations, r.currentTopics, r.learnTopics, helpAreasText(r), r.researchInterest,
    r.attendedEvent, r.eventDetails, r.hours2027, r.suggestions, new Date(r.updatedAt).toLocaleString('pt-BR'),
  ]);
  return `﻿${[header, ...body].map(line => line.map(cell).join(';')).join('\r\n')}`;
}

/** O Gmail recusa links muito longos, então os destinatários vão em lotes. */
export const EMAIL_BATCH = 40;

export function surveyEmail(url: string, deadline: string) {
  const date = deadline ? new Date(`${deadline}T12:00:00`).toLocaleDateString('pt-BR') : '';
  return {
    subject: '[LAJE] Pesquisa 2027: queremos ouvir você!',
    body: `Olá, membros da LAJE!\n\n` +
      `Estamos planejando 2027 e queremos saber o que você espera da liga. Preparamos uma pesquisa rápida no portal sobre:\n\n` +
      `• suas expectativas para 2027;\n` +
      `• o que você já estuda e o que quer aprender;\n` +
      `• as áreas em que pode ajudar e o interesse em pesquisa;\n` +
      `• a participação nos eventos e o tempo que pretende dedicar;\n` +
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
