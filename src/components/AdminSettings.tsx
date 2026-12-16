import React, { useState, useEffect } from 'react';
import { collection, query, getDocs, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { toast } from 'react-hot-toast';
import { Shield, Trash2, Plus, UserPlus } from 'lucide-react';
import AdminAccessBlocked from './AdminAccessBlocked';

interface AdminUser {
  id: string;
  email: string;
  addedAt: string;
}

interface AdminSettingsProps {
  isAdmin?: boolean;
  onNavigateHome?: () => void;
}

export default function AdminSettings({ isAdmin = false, onNavigateHome }: AdminSettingsProps = {}) {
  if (!isAdmin) {
    return (
      <AdminAccessBlocked 
        title="Acesso Restrito: Administradores"
        onNavigateHome={onNavigateHome}
      />
    );
  }

  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [newEmail, setNewEmail] = useState('');

  // Quem marcou RH ou diretoria no formulário. O cargo sozinho não dá acesso: alguém da diretoria confirma aqui.
  const [declared, setDeclared] = useState<Array<{ name: string; email: string; role: string }>>([]);

  const hardcodedAdmins = ['isadora.mlima@ufpe.br', 'isadorasdml@gmail.com'];

  const fetchAdmins = async () => {
    try {
      const q = query(collection(db, 'admins'));
      const querySnapshot = await getDocs(q);
      const adminList: AdminUser[] = [];
      querySnapshot.forEach((docSnap) => {
        const data = docSnap.data();
        const email = (data.email || '').toLowerCase().trim();
        if (email === 'isadorasdml@gmail.com' || docSnap.id.toLowerCase().trim() === 'isadorasdml@gmail.com') {
          deleteDoc(doc(db, 'admins', docSnap.id)).catch(() => {});
        } else {
          adminList.push({ id: docSnap.id, ...data } as AdminUser);
        }
      });
      setAdmins(adminList);
    } catch (err) {
      console.error("Failed to fetch admins", err);
      toast.error('Erro ao carregar lista de administradores');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isAdmin) return;
    fetchAdmins();
    getDocs(collection(db, 'responses')).then(snap => {
      const people = snap.docs
        .map(d => d.data())
        .filter(d => d.status !== 'Ex-membro' && /rh|recursos humanos|diret[oó]ri/i.test(d.leagueRole || ''))
        .map(d => ({ name: d.name || '', email: String(d.email || '').toLowerCase().trim(), role: d.leagueRole }))
        .filter(p => p.email.includes('@'));
      setDeclared(people.filter((p, i) => people.findIndex(x => x.email === p.email) === i));
    }).catch(err => {
      console.error('Falha ao carregar os cargos declarados', err);
      toast.error('Erro ao carregar quem marcou RH ou diretoria');
    });
  }, [isAdmin]);

  const emailOf = (a: AdminUser) => (a.email || '').toLowerCase().trim();
  const hasAccess = (email: string) => hardcodedAdmins.includes(email) || admins.some(a => a.id === email && emailOf(a) === email);
  const awaiting = loading ? [] : [
    ...admins.filter(a => !hasAccess(emailOf(a))).map(a => ({ name: 'Registro antigo', email: emailOf(a), role: 'sem efeito' })),
    ...declared.filter(p => !hasAccess(p.email)),
  ].filter((p, i, all) => p.email.includes('@') && all.findIndex(x => x.email === p.email) === i);

  const [granting, setGranting] = useState(false);

  const grantAccess = async (emails: string[]) => {
    const pending = emails.filter(email => !hasAccess(email));
    if (!pending.length) {
      toast.error(emails.length === 1 ? 'Este e-mail já tem permissões de Administrador' : 'Todos esses e-mails já têm acesso');
      return false;
    }
    setGranting(true);
    const results = await Promise.allSettled(pending.map(async email => {
      // Usando o e-mail como ID do documento: é por esse ID que as regras do Firestore reconhecem o acesso.
      await setDoc(doc(db, 'admins', email), { email, addedAt: new Date().toISOString() });
      await Promise.all(admins.filter(a => emailOf(a) === email && a.id !== email).map(a => deleteDoc(doc(db, 'admins', a.id))));
    }));
    results.forEach(r => { if (r.status === 'rejected') console.error('Erro ao adicionar administrador:', r.reason); });
    const failed = results.filter(r => r.status === 'rejected').length;
    if (failed) toast.error(`${failed} de ${results.length} acessos não foram salvos. Tente de novo.`);
    else toast.success(results.length === 1 ? 'Administrador adicionado com sucesso!' : `${results.length} administradores adicionados com sucesso!`);
    await fetchAdmins();
    setGranting(false);
    return !failed;
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    // Aceita vários e-mails colados de uma vez, com qualquer texto entre eles.
    const emails: string[] = Array.from(new Set<string>(newEmail.toLowerCase().match(/[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]+/g) || []));
    if (!emails.length) {
      toast.error('Por favor, insira um e-mail válido');
      return;
    }
    if (await grantAccess(emails)) setNewEmail('');
  };
  const handleRemoveAdmin = async (id: string, email: string) => {
    try {
      await deleteDoc(doc(db, 'admins', id));
      toast.success('Administrador removido com sucesso!');
      fetchAdmins();
    } catch (err) {
      console.error(err);
      toast.error('Erro: ' + (err.message || 'desconhecido'));
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-8 animate-in fade-in duration-500">
      <div className="flex justify-between items-end">
        <div>
          <h2 className="text-2xl font-['Syne'] font-bold text-[var(--color-ink)] mb-2">Permissões de Acesso</h2>
          <p className="text-[var(--color-ink-muted)] text-sm">Gerencie quem tem acesso ao Dashboard e ferramentas do Diretório.</p>
        </div>
      </div>

      <div className="bg-[rgba(255,255,255,0.02)] border border-[var(--color-ink-faint)]  p-6">
        <h3 className="text-[1.1rem] font-bold mb-4 flex items-center gap-2">
          <UserPlus size={18} />
          Adicionar Novo Administrador
        </h3>
        <form onSubmit={handleAddAdmin} className="flex gap-4">
          <textarea
            rows={2}
            aria-label="E-mails dos novos membros do Diretório"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="Digite ou cole um ou mais e-mails..."
            className="flex-1 bg-[rgba(0,0,0,0.2)] border border-[var(--color-ink-faint)] p-3  text-[var(--color-ink)] focus:border-[var(--color-ink-muted)] outline-none"
          />
          <button 
            type="submit"
            disabled={granting}
            className="disabled:opacity-50 bg-[var(--color-ink)] text-[var(--color-bg-dark)] px-6 py-3  font-bold flex items-center gap-2 hover:opacity-90 transition-opacity"
          >
            <Plus size={18} />
            Conceder Acesso
          </button>
        </form>
      </div>

      {awaiting.length > 0 && (
        <div className="border border-amber-500/40 bg-amber-500/10 p-6">
          <h3 className="text-[1.1rem] font-bold mb-2">Constam como RH ou diretoria, mas não têm acesso</h3>
          <p className="text-sm text-[var(--color-ink-muted)] mb-4">São pessoas que marcaram esse cargo no próprio formulário ou registros antigos que deixaram de valer. Confira a lista: se todas forem da diretoria, mantenha o acesso de todas de uma vez. Se não, conceda uma a uma.</p>
          <button
            type="button"
            disabled={granting}
            onClick={() => void grantAccess(awaiting.map(p => p.email))}
            className="mb-5 bg-amber-500 hover:bg-amber-400 text-gray-950 px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            {granting ? 'Salvando…' : `Manter acesso de todas (${awaiting.length})`}
          </button>
          <ul className="space-y-3">
            {awaiting.map(p => (
              <li key={p.email} className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <div className="font-medium break-words">{p.email}</div>
                  <div className="text-[var(--color-ink-muted)] break-words">{p.name} · {p.role}</div>
                </div>
                <button
                  type="button"
                  disabled={granting}
                  onClick={() => void grantAccess([p.email])}
                  aria-label={`Conceder acesso a ${p.email}`}
                  className="bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 px-3 py-1.5 text-xs font-bold cursor-pointer"
                >
                  Conceder acesso
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-[rgba(255,255,255,0.02)] border border-[var(--color-ink-faint)]  overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--color-ink-faint)] bg-[rgba(255,255,255,0.01)] text-[0.8rem] uppercase tracking-wider text-[var(--color-ink-muted)]">
              <th className="p-4 font-medium">E-mail</th>
              <th className="p-4 font-medium">Tipo de Acesso</th>
              <th className="p-4 font-medium text-right">Ações</th>
            </tr>
          </thead>
          <tbody>
            {hardcodedAdmins.map((email) => (
              <tr key={email} className="border-b border-[var(--color-ink-faint)] hover:bg-[rgba(255,255,255,0.02)] transition-colors">
                <td className="p-4 font-medium flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-[var(--color-accent)] flex items-center justify-center text-[var(--color-bg-dark)] font-bold">
                    {email[0].toUpperCase()}
                  </div>
                  {email}
                </td>
                <td className="p-4">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[rgba(16,185,129,0.1)] text-[#10b981] text-[0.7rem] font-bold uppercase tracking-wider border border-[rgba(16,185,129,0.2)]">
                    <Shield size={12} /> Criadora do site
                  </span>
                </td>
                <td className="p-4 text-right text-[var(--color-ink-muted)] text-sm">
                  Padrão do Sistema
                </td>
              </tr>
            ))}
            
            {loading ? (
              <tr>
                <td colSpan={3} className="p-8 text-center text-[var(--color-ink-muted)]">Carregando...</td>
              </tr>
            ) : admins.length === 0 ? (
              <tr>
                <td colSpan={3} className="p-8 text-center text-[var(--color-ink-muted)] border-t border-[var(--color-ink-faint)]">
                  Nenhum administrador adicional cadastrado.
                </td>
              </tr>
            ) : (
              admins.map((admin) => (
                <tr key={admin.id} className="border-b border-[var(--color-ink-faint)] hover:bg-[rgba(255,255,255,0.02)] transition-colors last:border-0">
                  <td className="p-4 font-medium flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[var(--color-ink-faint)] flex items-center justify-center text-[var(--color-ink)] font-bold">
                      {admin.email[0].toUpperCase()}
                    </div>
                    {admin.email}
                  </td>
                  <td className="p-4">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[0.7rem] font-bold uppercase tracking-wider">
                      {hasAccess(emailOf(admin)) ? 'Membro do Diretório' : 'Registro antigo, sem efeito'}
                    </span>
                  </td>
                  <td className="p-4 text-right">
                    <button 
                      onClick={() => handleRemoveAdmin(admin.id, admin.email)}
                      className="p-2 text-[var(--color-ink-muted)] hover:text-[#ef4444] hover:bg-[rgba(239,68,68,0.1)]  transition-colors"
                      title="Remover Acesso"
                    >
                      <Trash2 size={18} />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
