import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import axios from 'axios';
import { getIFoodIntegration, saveIFoodIntegration } from '../services/api';
import type { IFoodIntegration } from '../services/api';
import { useFeedback } from './Feedback';

export function AdminStoreIFood({ businessId }: { businessId: string }) {
  const [revision, setRevision] = useState(0);
  const [settings, setSettings] = useState<IFoodIntegration | null>(null);
  const [merchantId, setMerchantId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { showToast } = useFeedback();

  useEffect(() => {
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
      if (!controller.signal.aborted) setError('Não foi possível carregar a integração.');
    });
    return () => controller.abort();
  }, [businessId, revision]);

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
    <section className="business-info store-integration" aria-labelledby="ifood-integration-title">
      <header className="business-info-heading">
        <div>
          <h3 id="ifood-integration-title">iFood</h3>
          <p>Receba os pedidos do iFood na lista de pedidos da loja.</p>
        </div>
        {settings && <span className="store-integration-status" data-enabled={settings.enabled}>
          {settings.enabled ? 'Habilitada' : 'Desabilitada'}
        </span>}
      </header>
      {error && <p className="error-message" role="alert">{error}</p>}
      {!settings && (error
        ? <button type="button" className="btn-secondary" onClick={() => setRevision((value) => value + 1)}>Tentar novamente</button>
        : <p role="status">Carregando integração…</p>)}
      {settings && <form onSubmit={save} autoComplete="off">
        {settings.enabled && (settings.last_success_at || !settings.last_error) && <p role="status">
          {settings.last_success_at
            ? `Última sincronização em ${new Date(settings.last_success_at).toLocaleString('pt-BR')}.`
            : 'Aguardando a primeira sincronização.'}
        </p>}
        {settings.last_error && <p className="error-message" role="alert">{settings.last_error}</p>}
        {!settings.serverReady && <p className="error-message" role="alert">Configure IFOOD_CREDENTIAL_ENCRYPTION_KEY no backend para usar a integração.</p>}
        <fieldset className="store-integration-fields" disabled={saving}>
          <legend>Credenciais do aplicativo</legend>
          <p>Solicite acesso à loja no Portal do Desenvolvedor iFood e aguarde a aprovação no Portal do Parceiro.</p>
          <div className="business-edit-grid">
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
            <div className="form-group store-integration-secret">
              <label htmlFor={`ifood-secret-${businessId}`}>Client Secret</label>
              <input id={`ifood-secret-${businessId}`} type="password" autoComplete="new-password" value={clientSecret}
                required={credentialsChanged} maxLength={2048} aria-describedby={!credentialsChanged ? 'ifood-secret-help' : undefined}
                onChange={(event) => setClientSecret(event.target.value)} />
              {!credentialsChanged && <small id="ifood-secret-help">Deixe em branco para manter o segredo atual.</small>}
            </div>
          </div>
        </fieldset>
        <fieldset className="store-integration-actions" aria-label="Recebimento de pedidos" disabled={saving}>
          <label className="admin-ifood-checkbox">
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            <span>Receber pedidos do iFood</span>
          </label>
          <button type="submit" className="btn-primary" disabled={!settings.serverReady && (enabled || credentialsChanged || !!clientSecret)}>
            {saving ? 'Salvando…' : 'Salvar integração'}
          </button>
        </fieldset>
      </form>}
    </section>
  );
}
