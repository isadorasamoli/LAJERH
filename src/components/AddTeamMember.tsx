import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { loadPublicBirthdays } from '../lib/birthdays';
import { norm } from '../lib/portal';

/**
 * Coloca uma pessoa na equipe, só pelo nome. As sugestões vêm de listas que todo membro lê (aniversários e
 * perfis da Temporada), porque os cadastros são só da diretoria. Não dá permissão de edição: isso é em "Quem pode editar".
 */
export default function AddTeamMember({ team, profileNames, onAdd }: {
  team: string[];
  profileNames: string[];
  onAdd: (entry: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [saving, setSaving] = useState(false);
  const [listed, setListed] = useState<Array<{ name: string; leagueRole: string }>>([]);
  useEffect(() => { loadPublicBirthdays().then(setListed).catch(() => undefined); }, []);

  const suggestions = useMemo(() => {
    const found = new Map<string, string>();
    [...listed.map(p => p.name), ...profileNames].forEach(n => { if (norm(n) && !found.has(norm(n))) found.set(norm(n), n.trim()); });
    team.forEach(n => found.delete(norm(n)));
    return [...found.values()].sort((a, b) => a.localeCompare(b));
  }, [listed, profileNames, team]);

  const pickName = (value: string) => {
    setName(value);
    const person = listed.find(p => norm(p.name) === norm(value));
    if (person && !role) setRole(person.leagueRole.split(',')[0].trim());
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    // Vírgula, ponto e vírgula e parênteses separam as pessoas e as funções no texto da equipe.
    const clean = (value: string) => value.replace(/[,;()\n]+/g, ' ').replace(/\s+/g, ' ').trim();
    const who = clean(name);
    if (!who) return;
    if (team.some(n => norm(n) === norm(who))) { toast.error(`${who} já está na equipe.`); return; }
    setSaving(true);
    try {
      await onAdd(clean(role) ? `${who} (${clean(role)})` : who);
      toast.success(`${who} entrou na equipe.`);
      setName('');
      setRole('');
    } catch (err) {
      console.error('Falha ao adicionar à equipe', err);
      toast.error('Não consegui adicionar. Peça para a diretoria conferir a sua permissão neste projeto.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="lp-form" onSubmit={event => void submit(event)}>
      <div className="lp-two">
        <div className="lp-field">
          <label htmlFor="team-name">Nome da pessoa</label>
          <input id="team-name" required maxLength={120} list="team-suggestions" autoComplete="off" value={name} onChange={event => pickName(event.target.value)} placeholder="Digite e escolha na lista" />
          <datalist id="team-suggestions">{suggestions.map(n => <option key={n} value={n} />)}</datalist>
        </div>
        <div className="lp-field">
          <label htmlFor="team-role">Função no projeto (opcional)</label>
          <input id="team-role" maxLength={80} value={role} onChange={event => setRole(event.target.value)} placeholder="Ex.: Arte" />
        </div>
      </div>
      <p className="hint">Entrar na equipe não dá permissão para editar. Isso é com o líder ou a diretoria, em "Quem pode editar".</p>
      <div className="lp-row"><button className="lp-btn primary" type="submit" disabled={saving}><Plus />Adicionar à equipe</button></div>
    </form>
  );
}
