import { FormEvent, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../context/store';
import { api, resolveAssetUrl } from '../services/api';
import { useFeedback } from './Feedback';
import '../styles/virtual-fitting.css';

const base = '/virtual-fitting';
const types = 'image/jpeg,image/png,image/webp';
const labels = { chest: 'Busto/tórax', waist: 'Cintura', hips: 'Quadril' };
type Measurement = keyof typeof labels;
type Measurements = Partial<Record<Measurement, number>>;
type MeasurementInputs = Partial<Record<Measurement, string>>;
const measurementFields: Measurement[] = ['chest', 'waist', 'hips'];
type Photo = { id: string; created_at: string };
type Job = {
  id: string; product_name: string; status: 'queued' | 'submitting' | 'processing' | 'completed' | 'failed';
  measurements: Measurements; size_chart: string;
};
type Account = { available: boolean; canUpload?: boolean; photos: Photo[]; jobs: Job[]; measurements?: Measurements };
type Availability = { available: boolean; category?: string; sizeChart?: string };
type ProductConfig = { enabled: boolean; image_url: string | null; category: string | null; photo_type: string | null; size_chart: string | null };

function errorMessage(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { error?: unknown } } })?.response?.data?.error;
  return typeof message === 'string' && (error as { response?: { status?: number } })?.response?.status !== 500 ? message : fallback;
}

async function uploadPhoto(file: File, save: boolean): Promise<Photo> {
  const form = new FormData();
  form.append('photo', file);
  form.append('save', String(save));
  return (await api.post(base + '/photos', form, { headers: { 'Content-Type': 'multipart/form-data' } })).data;
}

function PrivateImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    let objectUrl = '';
    api.get(base + path, { responseType: 'blob', signal: request.signal }).then(({ data }) => {
      if (request.signal.aborted) return;
      objectUrl = URL.createObjectURL(data);
      setUrl(objectUrl);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => {
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  if (failed) return <span>Imagem indisponível</span>;
  return url ? <img src={url} alt={alt} /> : <span>Carregando imagem…</span>;
}

function FitReference({ sizeChart, measurements }: { sizeChart?: string; measurements?: Job['measurements'] }) {
  return <>
    {sizeChart && <p className="fitting-chart"><strong>Tabela da peça em cm</strong>{'\n'}{sizeChart}</p>}
    {!!measurements && Object.keys(measurements).length > 0 && <p>
      Suas medidas em cm · {Object.entries(measurements).map(([key, value]) => `${labels[key as Measurement]} ${value}`).join(' · ')}
    </p>}
    <p>Simulação visual. Compare suas medidas com a tabela da peça para escolher o tamanho.</p>
  </>;
}

function measurementInputs(measurements: Measurements = {}): MeasurementInputs {
  return Object.fromEntries(Object.entries(measurements).map(([key, value]) => [key, String(value)]));
}

function measurementValues(values: MeasurementInputs, fields: Measurement[] = measurementFields): Measurements {
  return Object.fromEntries(fields.flatMap(key => values[key] ? [[key, Number(values[key])]] : []));
}

function MeasurementFields({ fields, values, onChange }: {
  fields: Measurement[]; values: MeasurementInputs; onChange: (key: Measurement, value: string) => void;
}) {
  return <div className="fitting-measurements">{fields.map(key => <label key={key}>{labels[key]}
    <input type="number" min="20" max="300" step="0.1" value={values[key] ?? ''}
      onChange={event => onChange(key, event.target.value)} />
  </label>)}</div>;
}

function SavedMeasurementsForm({ saved }: { saved?: Measurements }) {
  const [values, setValues] = useState<MeasurementInputs>(() => measurementInputs(saved));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const measurements = measurementValues(values);
      await api.put(base + '/measurements', { measurements });
      setMessage(Object.keys(measurements).length ? 'Medidas salvas.' : 'Medidas removidas.');
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível salvar as medidas.'));
    } finally {
      setBusy(false);
    }
  }

  return <form className="fitting-form" onSubmit={save}>
    <fieldset disabled={busy}>
      <legend>Minhas medidas em cm</legend>
      <MeasurementFields fields={measurementFields} values={values} onChange={(key, value) => {
        setValues(previous => ({ ...previous, [key]: value }));
        setMessage('');
      }} />
      <p>Usaremos os valores salvos nas próximas provas. Para remover uma medida, deixe o campo vazio e salve.</p>
      <button className="btn-secondary">Salvar medidas</button>
    </fieldset>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function VirtualFittingAccount() {
  const { confirmAction } = useFeedback();
  const { hash } = useLocation();
  const title = useRef<HTMLHeadingElement>(null);
  const [account, setAccount] = useState<Account>();
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const active = account?.jobs.some(job => ['queued', 'submitting', 'processing'].includes(job.status)) || false;
  const available = account?.available;
  useEffect(() => {
    if (available && hash === '#fitting-account-title') title.current?.scrollIntoView({ block: 'start' });
  }, [available, hash]);
  useEffect(() => {
    const request = new AbortController();
    let timer: number;
    async function load() {
      try {
        const { data } = await api.get<Account>(base + '/account', { signal: request.signal });
        if (!request.signal.aborted) setAccount(data);
      } catch {
        if (!request.signal.aborted) setError('Não foi possível carregar o provador.');
      } finally {
        if (active && !request.signal.aborted) timer = window.setTimeout(load, 8000);
      }
    }
    void load();
    return () => { request.abort(); window.clearTimeout(timer); };
  }, [revision, active]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      await uploadPhoto(file, true);
      form.reset();
      setFile(undefined);
      setRevision(value => value + 1);
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível salvar a foto.'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(photo: Photo) {
    if (!(await confirmAction({ title: 'Excluir foto do provador?', message: 'A foto será removida da sua galeria privada.', confirmLabel: 'Excluir foto' }))) return;
    setBusy(true);
    setError('');
    try {
      await api.delete(base + '/photos/' + photo.id);
      setRevision(value => value + 1);
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível excluir a foto.'));
    } finally {
      setBusy(false);
    }
  }
  if (account && !account.available) return null;
  return <section className="fitting-panel" aria-labelledby="fitting-account-title">
    <h2 id="fitting-account-title" ref={title}>Provador virtual</h2>
    {error && <p role="alert">{error}</p>}
    {!account ? <p>Carregando provador…</p> : <>
      <SavedMeasurementsForm saved={account.measurements} />
      <h3>Minhas fotos</h3>
      <p>Salve até cinco fotos suas. Use uma foto de frente, com boa iluminação e a região da peça visível.</p>
      {account.canUpload && <form onSubmit={add} className="fitting-form">
        <label>Nova foto para a galeria <input type="file" accept={types} onChange={event => setFile(event.target.files?.[0])} disabled={busy || account.photos.length >= 5} /></label>
        <button className="btn-secondary" disabled={!file || busy || account.photos.length >= 5}>Salvar foto</button>
      </form>}
      <ul className="fitting-photos">{account.photos.map((photo, index) => <li key={photo.id}>
        <PrivateImage path={`/photos/${photo.id}/image`} alt={`Foto ${index + 1} do provador`} />
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void remove(photo)} aria-label={`Excluir foto ${index + 1}`}>Excluir</button>
      </li>)}</ul>
      <h3>Minhas provas</h3>
      <p>Resultados disponíveis por até 24 horas.</p>
      {account.jobs.length === 0 && <p>Nenhuma prova recente.</p>}
      <ul className="fitting-jobs">{account.jobs.map(job => <li key={job.id}>
        <h4>{job.product_name}</h4>
        <p role="status">{job.status === 'completed' ? 'Prova pronta' : job.status === 'failed' ? 'Geração indisponível. Você pode tentar novamente na peça.' : job.status === 'queued' ? 'Na fila' : 'Gerando prova'}</p>
        {job.status === 'completed' && <PrivateImage path={`/jobs/${job.id}/image`} alt={`Simulação de ${job.product_name}`} />}
        <FitReference sizeChart={job.size_chart} measurements={job.measurements} />
      </li>)}</ul>
    </>}
  </section>;
}

export function ProductFitting({ productId, returnTo }: { productId: string; returnTo: string }) {
  const userType = useAuthStore(state => state.userType);
  const [availability, setAvailability] = useState<Availability>();
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>();
  const [photoId, setPhotoId] = useState('');
  const [file, setFile] = useState<File>();
  const [save, setSave] = useState(false);
  const [measurements, setMeasurements] = useState<MeasurementInputs>({});
  const [saveMeasurements, setSaveMeasurements] = useState(false);
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState('');
  const submission = useRef<{ requestId: string; photoId?: string }>({ requestId: crypto.randomUUID() });
  const fields: Measurement[] = availability?.category === 'tops' ? ['chest', 'waist'] :
    availability?.category === 'bottoms' ? ['waist', 'hips'] : measurementFields;
  useEffect(() => {
    const request = new AbortController();
    api.get<Availability>(base + '/availability/' + productId, { signal: request.signal })
      .then(({ data }) => setAvailability(data)).catch(() => {});
    return () => request.abort();
  }, [productId]);

  async function begin() {
    setOpen(true);
    setError('');
    try {
      const { data } = await api.get<Account>(base + '/account');
      setPhotos(data.photos);
      setPhotoId(data.photos[0]?.id || '');
      setMeasurements(measurementInputs(data.measurements));
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível carregar suas fotos.'));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!photoId && !file)) return;
    setBusy(true);
    setError('');
    try {
      const request = submission.current;
      if (!request.photoId) request.photoId = photoId || (await uploadPhoto(file!, save)).id;
      await api.post(base + '/jobs', {
        productId, photoId: request.photoId, requestId: request.requestId,
        measurements: measurementValues(measurements, fields), saveMeasurements,
      });
      setQueued(true);
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível solicitar a prova.'));
    } finally {
      setBusy(false);
    }
  }
  function selectPhoto(value: string) {
    setPhotoId(value);
    setFile(undefined);
    submission.current = { requestId: crypto.randomUUID() };
  }
  if (!availability?.available || (userType && userType !== 'customer')) return null;
  if (!userType) return <Link className="btn-secondary" to="/login" state={{ from: returnTo }}>Provar</Link>;
  if (!open) return <button type="button" className="btn-secondary" onClick={() => void begin()}>Provar</button>;
  if (queued) return <div role="status">
    <p>O processamento da sua prova começou. Você pode continuar comprando e receberá uma notificação quando terminar se os avisos do navegador estiverem ativados.</p>
    <p>Acompanhe em <Link to="/account#fitting-account-title">Minha conta</Link>.</p>
  </div>;
  return <form className="fitting-form fitting-panel" onSubmit={submit}>
    <h3>Provar esta peça</h3>
    {error && <p role="alert">{error}</p>}
    {!photos ? <button type="button" className="btn-secondary" onClick={() => void begin()}>Carregar minhas fotos</button> : <>
      <fieldset disabled={busy}>
        <legend>Escolha sua foto</legend>
        <div className="fitting-photos">{photos.map((photo, index) => <label key={photo.id}>
          <input type="radio" name="fitting-photo" checked={photoId === photo.id} onChange={() => selectPhoto(photo.id)} />
          <PrivateImage path={`/photos/${photo.id}/image`} alt={`Foto ${index + 1}`} />
        </label>)}</div>
        {photos.length > 0 && <label><input type="radio" name="fitting-photo" checked={!photoId} onChange={() => selectPhoto('')} /> Enviar outra foto</label>}
        {!photoId && <>
          <label>Foto sua de frente <input type="file" accept={types} required onChange={event => {
            submission.current = { requestId: crypto.randomUUID() };
            setFile(event.target.files?.[0]);
          }} /></label>
          {photos.length < 5 && <label><input type="checkbox" checked={save} onChange={event => {
            submission.current = { requestId: crypto.randomUUID() };
            setSave(event.target.checked);
          }} /> Salvar na minha galeria</label>}
          <p>Uma foto temporária fica disponível por até uma hora.</p>
        </>}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Suas medidas em cm (opcional)</legend>
        <MeasurementFields fields={fields} values={measurements} onChange={(key, value) => {
          submission.current.requestId = crypto.randomUUID();
          setMeasurements(previous => ({ ...previous, [key]: value }));
        }} />
        <label><input type="checkbox" checked={saveMeasurements} disabled={!fields.some(key => measurements[key])}
          onChange={event => {
            submission.current.requestId = crypto.randomUUID();
            setSaveMeasurements(event.target.checked);
          }} /> Salvar medidas preenchidas para próximas provas</label>
        <FitReference sizeChart={availability.sizeChart} />
      </fieldset>
      <p>Ao solicitar a prova, sua foto será enviada ao Runpod para gerar a simulação.</p>
      <button className="btn-primary" disabled={busy || (!photoId && !file)}>{busy ? 'Enviando…' : 'Gerar prova'}</button>
    </>}
  </form>;
}

export function AdminFittingSwitch({ businessId }: { businessId: string }) {
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    api.get(base + '/stores/' + businessId, { signal: request.signal })
      .then(({ data }) => setEnabled(data.enabled)).catch(() => {
        if (!request.signal.aborted) setError('Não foi possível carregar o provador.');
      });
    return () => request.abort();
  }, [businessId]);
  async function change(value: boolean) {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.put(base + '/stores/' + businessId, { enabled: value });
      setEnabled(data.enabled);
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível atualizar o provador.'));
    } finally {
      setBusy(false);
    }
  }
  return <div><label><input type="checkbox" checked={enabled ?? false} disabled={busy || enabled === undefined}
    onChange={event => void change(event.target.checked)} /> Habilitar provador virtual</label>
    {error && <p role="alert">{error}</p>}</div>;
}

export function SellerFittingSettings({ productId, images, inline = false, onSaved }: {
  productId: string; images: string[]; inline?: boolean; onSaved?: (enabled: boolean) => void;
}) {
  const [settings, setSettings] = useState<ProductConfig>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const request = new AbortController();
    api.get<ProductConfig>(base + '/products/' + productId, { signal: request.signal })
      .then(({ data }) => setSettings(data)).catch(() => {
        if (!request.signal.aborted) setError('Não foi possível carregar a configuração do provador.');
      });
    return () => request.abort();
  }, [productId]);
  if (!settings?.enabled) {
    if (error) return <p role="alert">{error}</p>;
    if (!inline) return null;
    return <p role="status">{settings ? 'O provador está desabilitado para esta loja.' : 'Carregando provador…'}</p>;
  }
  const config = settings;
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.put(base + '/products/' + productId, {
        imageUrl: config.image_url || null, category: config.category || 'tops',
        photoType: config.photo_type || 'flat-lay', sizeChart: config.size_chart || '',
      });
      setMessage('Configuração do provador salva.');
      onSaved?.(Boolean(config.image_url));
    } catch (error) {
      setError(errorMessage(error, 'Não foi possível configurar o provador.'));
    } finally {
      setBusy(false);
    }
  }
  return <section className="fitting-panel">
    <h2>Provador virtual</h2>
    <form className="fitting-form" onSubmit={save}>
      <label>Foto de referência da peça
        <select value={settings.image_url ?? ''} onChange={event => setSettings({ ...settings, image_url: event.target.value || null })}>
          <option value="">Desativado para este produto</option>
          {images.map((url, index) => <option key={url} value={url}>Foto {index + 1}</option>)}
        </select>
      </label>
      {settings.image_url && <>
        <img className="fitting-reference" src={resolveAssetUrl(settings.image_url)} alt="Foto selecionada para provar" />
        <label>Tipo de peça <select value={settings.category ?? 'tops'} onChange={event => setSettings({ ...settings, category: event.target.value })}>
          <option value="tops">Parte de cima</option><option value="bottoms">Parte de baixo</option><option value="one-pieces">Peça única</option>
        </select></label>
        <label>Como a peça aparece <select value={settings.photo_type ?? 'flat-lay'} onChange={event => setSettings({ ...settings, photo_type: event.target.value })}>
          <option value="flat-lay">Fotografada sozinha</option><option value="model">Vestida em uma pessoa</option>
        </select></label>
        <label>Tabela de medidas em cm <textarea maxLength={1200} value={settings.size_chart ?? ''} onChange={event => setSettings({ ...settings, size_chart: event.target.value })} /></label>
      </>}
      <button className="btn-secondary" disabled={busy}>Salvar configuração do provador</button>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  </section>;
}
