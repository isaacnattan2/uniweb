import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { getStoreCashback, setStoreCashback } from '../services/api';
import type { StoreCashbackRule } from '../services/api';
import { CategoryOptions } from './CategoryOptions';
import { useFeedback } from './Feedback';

const scopeLabels = { store: 'Loja inteira', category: 'Categoria', product: 'Produto específico' };
const emptyForm = { scope: 'store' as StoreCashbackRule['scope'], target: '', percent: '' };
const keyOf = ({ scope, target }: StoreCashbackRule) => scope + ':' + target;
const percentage = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 });

export function StoreCashback({ businessId, products }: {
  businessId: string;
  products: { id: string; name: string; category?: string | null }[];
}) {
  const [rules, setRules] = useState<StoreCashbackRule[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { confirmAction, showToast } = useFeedback();

  useEffect(() => {
    let active = true;
    getStoreCashback(businessId).then((rows) => {
      if (active) setRules(rows);
    }).catch(() => {
      if (active) setError('Não foi possível carregar as regras de cashback.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [businessId]);

  function description(rule: StoreCashbackRule) {
    if (rule.scope === 'product') return products.find(({ id }) => id === rule.target)?.name ?? 'Produto indisponível';
    return rule.scope === 'category' ? rule.target : scopeLabels.store;
  }

  async function save(rule: StoreCashbackRule) {
    setBusy(true);
    setError('');
    try {
      await setStoreCashback(businessId, rule);
      setRules((current) => {
        const remaining = current.filter((item) => keyOf(item) !== keyOf(rule));
        return rule.rate ? [...remaining, rule] : remaining;
      });
      setForm(emptyForm);
      showToast(rule.rate ? 'Regra de cashback salva.' : 'Regra de cashback removida.');
    } catch (err) {
      setError(axios.isAxiosError(err) && err.response?.data?.error || 'Não foi possível salvar a regra de cashback.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="business-info store-coupons" aria-labelledby="store-cashback-heading">
      <h2 id="store-cashback-heading">Cashback</h2>
      <p>Para cada item, vale primeiro a regra do produto, depois a da categoria e por último a da loja.</p>
      <form onSubmit={(event) => {
        event.preventDefault();
        void save({ scope: form.scope, target: form.target, rate: Math.round(Number(form.percent) * 100) });
      }}>
        <fieldset disabled={busy || loading}>
          <legend>Configurar regra</legend>
          <div className="form-group">
            <label htmlFor="cashback-scope">Aplicar em</label>
            <select id="cashback-scope" value={form.scope} onChange={(event) => {
              setForm({ ...form, scope: event.target.value as StoreCashbackRule['scope'], target: '' });
            }}>
              {Object.entries(scopeLabels).map(([scope, label]) => <option key={scope} value={scope}>{label}</option>)}
            </select>
          </div>
          {form.scope !== 'store' && <div className="form-group">
            <label htmlFor="cashback-target">{scopeLabels[form.scope]}</label>
            <select id="cashback-target" required value={form.target}
              onChange={(event) => setForm({ ...form, target: event.target.value })}>
              <option value="">Selecione</option>
              {form.scope === 'category'
                ? <CategoryOptions kind="product" current={form.target}
                    extraValues={products.flatMap(({ category }) => category ? [category.trim().toLowerCase()] : [])} />
                : <>
                    {form.target && !products.some(({ id }) => id === form.target) &&
                      <option value={form.target}>Produto indisponível</option>}
                    {products.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </>}
            </select>
          </div>}
          <div className="form-group">
            <label htmlFor="cashback-rate">Porcentagem de retorno (%)</label>
            <input id="cashback-rate" type="number" min="0.01" max="100" step="0.01" required
              value={form.percent} onChange={(event) => setForm({ ...form, percent: event.target.value })} />
          </div>
          <button className="btn-primary" type="submit">Salvar regra</button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      {loading && <p role="status">Carregando regras…</p>}
      {!loading && !error && !rules.length && <p>Nenhuma regra de cashback cadastrada.</p>}
      {!!rules.length && <div className="products-table">
        <table>
          <thead><tr><th>Alcance</th><th>Aplicação</th><th>Retorno</th><th>Ações</th></tr></thead>
          <tbody>{rules.map((rule) => <tr key={keyOf(rule)}>
            <td>{scopeLabels[rule.scope]}</td>
            <td>{description(rule)}</td>
            <td>{percentage.format(rule.rate / 10000)}</td>
            <td>
              <button className="btn-secondary" type="button" disabled={busy} onClick={() => {
                setForm({ ...rule, percent: String(rule.rate / 100) });
                document.getElementById('cashback-rate')?.focus();
              }}>Editar</button>{' '}
              <button className="btn-secondary" type="button" disabled={busy} onClick={async () => {
                if (await confirmAction({ title: 'Remover regra de cashback?', message: description(rule), confirmLabel: 'Remover' })) {
                  await save({ ...rule, rate: 0 });
                }
              }}>Remover</button>
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  );
}
