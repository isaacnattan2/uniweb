import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import axios from 'axios';
import { getIFoodIntegration, saveIFoodIntegration } from '../services/api';
import type { IFoodIntegration } from '../services/api';
import { useFeedback } from './Feedback';

export function AdminStoreIFood({ businessId }: { businessId: string }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<IFoodIntegration | null>(null);
  const [merchantId, setMerchantId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { showToast } = useFeedback();

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setSettings(null);
    setError('');
    void getIFoodIntegration(businessId, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setSettings(data);
      setMerchantId(data.merchant_id ?? '');
      setClientId(data.client_id ?? '');
      setEnabled(data.enabled);
    }).catch(() => {
      if (!controller.signal.aborted) setError('Não foi possível carregar a integração. Feche e abra esta seção para tentar novamente.');
    });
    return () => controller.abort();
  }, [businessId, open]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const updated = await saveIFoodIntegration(businessId, { merchantId, clientId, clientSecret, enabled });
      setSettings(updated);
      setMerchantId(updated.merchant_id ?? '');
      setClientId(updated.client_id ?? '');
      showToast(enabled ? 'Integração habilitada. A sincronização será iniciada pelo servidor.' : 'Integração iFood desativada.');
    } catch (failure) {
      setError(axios.isAxiosError(failure) && typeof failure.response?.data?.error === 'string'
        ? failure.response.data.error : 'Não foi possível salvar a integração.');
    } finally {
      setClientSecret('');
      setSaving(false);
    }
  }

  const credentialsChanged = merchantId.trim().toLowerCase() !== settings?.merchant_id
    || clientId.trim() !== settings?.client_id;

  return (
    <details onToggle={(event) => {
      setOpen(event.currentTarget.open);
      if (!event.currentTarget.open) setClientSecret('');
    }}>
      <summary>Integração iFood</summary>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!settings && !error && open && <p role="status">Carregando integração…</p>}
      {settings && <form onSubmit={save} autoComplete="off">
        <p>Solicite acesso à loja no Portal do Desenvolvedor iFood. Após a aprovação no Portal do Parceiro,
          salve as credenciais do aplicativo e habilite o recebimento de pedidos.</p>
        <p role="status">
          {settings.enabled ? 'Recebimento habilitado.' : 'Recebimento desabilitado.'}
          {settings.enabled && settings.last_success_at &&
            ` Última sincronização em ${new Date(settings.last_success_at).toLocaleString('pt-BR')}.`}
          {settings.enabled && !settings.last_success_at && !settings.last_error && ' Aguardando a primeira sincronização.'}
        </p>
        {settings.last_error && <p role="alert">{settings.last_error}</p>}
        {!settings.serverReady && <p role="alert">O backend precisa da variável IFOOD_CREDENTIAL_ENCRYPTION_KEY para usar a integração.</p>}
        <fieldset disabled={saving}>
          <div className="form-group">
            <label htmlFor={`ifood-merchant-${businessId}`}>Merchant ID</label>
            <input id={`ifood-merchant-${businessId}`} value={merchantId} onChange={(event) => setMerchantId(event.target.value)}
              required maxLength={36} pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}" />
          </div>
          <div className="form-group">
            <label htmlFor={`ifood-client-${businessId}`}>Client ID</label>
            <input id={`ifood-client-${businessId}`} value={clientId} required maxLength={256}
              onChange={(event) => setClientId(event.target.value)} />
          </div>
          <div className="form-group">
            <label htmlFor={`ifood-secret-${businessId}`}>Client Secret</label>
            <input id={`ifood-secret-${businessId}`} type="password" autoComplete="new-password" value={clientSecret}
              required={credentialsChanged} maxLength={2048} placeholder={credentialsChanged ? undefined : 'Em branco para manter o atual'}
              onChange={(event) => setClientSecret(event.target.value)} />
          </div>
          <label>
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            {' '}Receber pedidos do iFood
          </label>
          <div className="card-actions">
            <button type="submit" className="btn-primary" disabled={!settings.serverReady && (enabled || credentialsChanged || !!clientSecret)}>
              {saving ? 'Salvando…' : 'Salvar integração'}
            </button>
          </div>
        </fieldset>
      </form>}
    </details>
  );
}
