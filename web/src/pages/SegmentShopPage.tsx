import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getAllBusinesses, getProductsPublic, getRecentProducts, resolveAssetUrl, searchProducts } from '../services/api';
import type { PublicBusiness, PublicProduct } from '../services/api';
import { RatingLabel } from '../components/RatingControl';
import { MarketplaceCashbackBadge } from '../components/MarketplaceCashbackBadge';
import { shopSegments } from '../utils/shopSegments';
import type { ShopSegment } from '../utils/shopSegments';
import '../styles/segment-shop.css';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

export function SegmentShopPage({ segment }: { segment: ShopSegment }) {
  const copy = shopSegments[segment];
  const [params, setParams] = useSearchParams();
  const term = (params.get('q') ?? '').trim();
  const category = params.get('tipo') ?? '';
  const [stores, setStores] = useState<PublicBusiness[]>([]);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [storesState, setStoresState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [productsState, setProductsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setStoresState('loading');
    void getAllBusinesses(false, segment).then((data) => {
      if (active) {
        setStores(data.filter((store) => copy.storeCategory.test(normalize(store.category ?? ''))));
        setStoresState('ready');
      }
    }).catch(() => { if (active) setStoresState('error'); });
    return () => { active = false; };
  }, [copy, revision, segment]);

  useEffect(() => {
    if (storesState !== 'ready') return;
    let active = true;
    setProductsState('loading');
    if (term.length === 1 || stores.length === 0) {
      setProducts([]);
      setProductsState('ready');
      return;
    }
    async function loadProducts() {
      const isSegmentProduct = (product: PublicProduct) => copy.productCategory.test(normalize(product.category ?? ''));
      const storeIds = new Set(stores.map(({ id }) => id));
      const data = await (term ? searchProducts(term, undefined, false, segment) : getRecentProducts(undefined, false, segment));
      if (!active) return;
      const scoped = data.filter((product) => storeIds.has(product.business_id) && isSegmentProduct(product));
      if (scoped.length === data.length) return scoped;

      // An unscoped response is limited before filtering. Read the selected stores directly.
      const search = normalize(term);
      const menus = await Promise.allSettled(stores.map(async (store) => {
        const menu = await getProductsPublic(store.id);
        return menu.filter((product) => isSegmentProduct(product) && (
          !search || normalize(product.name + ' ' + (product.description ?? '')).includes(search)
        )).map((product) => ({ ...product, business_name: store.name }));
      }));
      if (menus.every((menu) => menu.status === 'rejected') && !scoped.length) {
        throw new Error('Não foi possível carregar os cardápios.');
      }
      const productsById = new Map(scoped.map((product) => [product.id, product]));
      for (const menu of menus) {
        if (menu.status === 'fulfilled') {
          for (const product of menu.value) productsById.set(product.id, product);
        }
      }
      return [...productsById.values()];
    }
    void loadProducts().then((data) => {
      if (!active || !data) return;
      setProducts(data);
      setProductsState('ready');
    }).catch(() => { if (active) setProductsState('error'); });
    return () => { active = false; };
  }, [term, stores, storesState, segment, copy]);

  const labels = new Map<string, string>();
  for (const store of stores) {
    const label = store.category_label || store.category;
    if (label) labels.set(normalize(store.category || label), label);
  }
  const categories = [...labels].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  const filteredStores = stores.filter((store) => !category || category === normalize(store.category || store.category_label || ''));
  const storeIds = new Set(filteredStores.map(({ id }) => id));
  const visibleProducts = products.filter((product) => storeIds.has(product.business_id));
  const visibleStores = term ? filteredStores.filter((store) =>
    normalize([store.name, store.category_label, store.category, store.description].filter(Boolean).join(' ')).includes(normalize(term))
    || visibleProducts.some((product) => product.business_id === store.id)) : filteredStores;
  const failed = storesState === 'error' || productsState === 'error';

  return (
    <div className="segment-shop" data-segment={segment}>
      <div className="container">
        <Link className="segment-back" to="/shop">← Marketplace</Link>
        <section className="segment-hero" aria-labelledby="segment-title">
          <img src={copy.image} alt="" fetchPriority="high" />
          <div className="segment-hero-copy">
            <p>Uni · Comida</p>
            <h1 id="segment-title">{copy.title}</h1>
            <p>Descubra restaurantes, lanchonetes e pratos para a sua próxima refeição.</p>
            <a href="#segment-dishes">{copy.action} <span aria-hidden="true">↓</span></a>
          </div>
        </section>

        {failed && <div className="segment-feedback" role="alert">
          <p>Parte do catálogo está indisponível.</p>
          <button className="btn-secondary" type="button" onClick={() => setRevision((value) => value + 1)}>Tentar novamente</button>
        </div>}
        {term && <div className="segment-query">
          <p>Busca por “{term}”</p>
          <Link to={copy.path}>Limpar busca</Link>
        </div>}

        <section className="segment-section" aria-labelledby="segment-dishes">
          <div className="segment-section-heading">
            <h2 id="segment-dishes">{copy.products}</h2>
            {categories.length > 1 && <div className="segment-filters" role="group" aria-label="Tipo de loja">
              {[['', 'Todos'], ...categories].map(([value, label]) => (
                <button key={value} type="button" aria-pressed={category === value} onClick={() => setParams((current) => {
                  const next = new URLSearchParams(current);
                  if (value) next.set('tipo', value);
                  else next.delete('tipo');
                  return next;
                })}>{label}</button>
              ))}
            </div>}
          </div>
          {(storesState === 'loading' || (storesState === 'ready' && productsState === 'loading')) && <p role="status">Carregando pratos…</p>}
          {productsState === 'ready' && storesState === 'ready' && (visibleProducts.length ? <div className="segment-dishes">
            {visibleProducts.map((product) => {
              const url = `/store/${product.business_id}?product=${encodeURIComponent(product.id)}`;
              const photo = product.images?.[0]?.image_url;
              return <article className="segment-dish" key={product.id}>
                <Link to={url} className="segment-dish-photo" tabIndex={-1} aria-hidden="true">
                  {photo ? <img src={resolveAssetUrl(photo)} alt="" loading="lazy" /> : <span>Sem foto</span>}
                </Link>
                <div className="segment-dish-copy">
                  <p className="segment-category">{product.business_name}</p>
                  <h3><Link to={url}>{product.name}</Link></h3>
                  {product.description && <p>{product.description}</p>}
                  <div className="segment-dish-price">
                    <strong>{currency.format(Number(product.price))}</strong>
                    <MarketplaceCashbackBadge rate={product.cashback_rate ?? null} />
                  </div>
                  {product.stock <= 0 ? <small>Indisponível para pedido</small> :
                    !!product.rating_count && <small><RatingLabel {...product} /></small>}
                </div>
              </article>;
            })}
          </div> : <p className="segment-feedback">{term.length === 1 ? 'Digite pelo menos dois caracteres para buscar.' : copy.emptyProducts}</p>)}
        </section>

        <section className="segment-section" aria-labelledby="estabelecimentos">
          <h2 id="estabelecimentos">{copy.stores}</h2>
          {storesState === 'loading' && <p role="status">Carregando estabelecimentos…</p>}
          {storesState === 'ready' && (visibleStores.length ? <div className="segment-stores">
            {visibleStores.map((store) => (
              <article className="segment-store" key={store.id}>
                <Link to={`/store/${store.id}`} className="segment-store-photo" tabIndex={-1} aria-hidden="true">
                  {store.logo_url ? <img src={resolveAssetUrl(store.logo_url)} alt="" loading="lazy" /> :
                    <span>{store.name.slice(0, 2).toUpperCase()}</span>}
                </Link>
                <div className="segment-store-copy">
                  <p className="segment-category">{store.category_label || store.category}</p>
                  <h3><Link to={`/store/${store.id}`}>{store.name}</Link></h3>
                  {store.description && <p>{store.description}</p>}
                  <Link className="segment-store-menu" to={`/store/${store.id}`}>{copy.storeLink} →</Link>
                </div>
              </article>
            ))}
          </div> : <p className="segment-feedback">Nenhum estabelecimento encontrado.</p>)}
        </section>
      </div>
    </div>
  );
}
