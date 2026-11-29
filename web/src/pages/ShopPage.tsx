import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getAllBusinesses, getMarketplaceCategories, getRecentProducts, getShopAds, resolveAssetUrl, searchProducts } from '../services/api';
import type { MarketplaceAd, MarketplaceCategory, PublicBusiness, PublicProduct } from '../services/api';
import { useCartStore } from '../context/store';
import { RatingLabel } from '../components/RatingControl';
import { ShopCarousel } from '../components/ShopCarousel';
import { ShopCategoryCarousel } from '../components/ShopCategoryCarousel';
import { MarketplaceCashbackBadge } from '../components/MarketplaceCashbackBadge';
import { FavoriteButton } from '../components/CustomerFavorites';
import '../styles/shop.css';

const platformBanners = [
  {
    id: 'uniweb-vitrine',
    image: '/marketplace-editorial.jpg',
    title: 'Encontre seu próximo favorito.',
    description: 'Explore produtos de várias lojas e descubra onde suas compras rendem cashback.',
  },
  {
    id: 'uniweb-casa',
    image: '/marketplace-editorial-casa.jpg',
    title: 'Seu dia a dia, do seu jeito.',
    description: 'Descubra o que as lojas do Uniweb têm para você.',
  },
  {
    id: 'uniweb-tecnologia',
    image: '/marketplace-editorial-tecnologia.jpg',
    title: 'Tecnologia para sua rotina.',
    description: 'Explore eletrônicos e acessórios de diferentes lojas.',
  },
];

const platformSlides = platformBanners.map(({ id, image, title, description }, index) => ({
  id,
  title: 'Uniweb · ' + title,
  content: (
    <div className="shop-hero">
      <img className="shop-hero-image" src={image} alt="" fetchPriority={index === 0 ? 'high' : 'auto'} />
      <div className="shop-hero-copy">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  ),
}));

export function ShopPage() {
  const [params, setParams] = useSearchParams();
  const category = params.get('category') || '';
  const cashbackOnly = params.get('cashback') === 'true';
  const [ads, setAds] = useState<MarketplaceAd[]>([]);
  const [categories, setCategories] = useState<MarketplaceCategory[]>([]);
  const [categoryError, setCategoryError] = useState(false);
  const query = (params.get('q') || '').trim();
  const addToCart = useCartStore((state) => state.addToCart);
  const cartError = useCartStore((state) => state.error);
  const [businesses, setBusinesses] = useState<PublicBusiness[]>([]);
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [storesError, setStoresError] = useState(false);
  const [addedName, setAddedName] = useState('');

  useEffect(() => {
    let active = true;
    getShopAds().then((data) => { if (active) setAds(data); })
      .catch(() => { if (active) setAds([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    getMarketplaceCategories().then((data) => {
      if (active) setCategories(data.filter((item) => item.kind === 'product'));
    }).catch(() => {
      if (active) setCategoryError(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setStoresError(false);
    setAddedName('');

    if (query && query.length < 2) {
      setLoading(false);
      setError('Digite pelo menos 2 caracteres para buscar.');
      return () => { active = false; };
    }

    const loadProducts = (query ? searchProducts(query, category, cashbackOnly) : getRecentProducts(category, cashbackOnly)).then((data) => {
      if (active) setProducts(data);
    }).catch(() => {
      if (active) setError(query ? 'Não foi possível buscar produtos.' : 'Não foi possível carregar os produtos recentes.');
    });
    const loadStores = query ? Promise.resolve() : getAllBusinesses(cashbackOnly).then((data) => {
      if (active) setBusinesses(data);
    }).catch(() => {
      if (active) setStoresError(true);
    });
    void Promise.all([loadProducts, loadStores]).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [query, category, cashbackOnly]);

  async function handleAddToCart(product: PublicProduct) {
    setAddedName('');
    const added = await addToCart({
      productId: product.id,
      name: product.name,
      price: Number(product.price),
      businessId: product.business_id,
      businessName: product.business_name || 'Loja',
      quantity: 1,
    });
    if (added) setAddedName(product.name);
  }

  return (
    <div className="shop-page">
      <div className="container">
        <h1 className="marketplace-screen-reader">Marketplace</h1>
        {!query && <div className="shop-segment-link">
          <Link to="/shop/comida" className="shop-secondary-link">Restaurantes e lanchonetes →</Link>
          <Link to="/shop/vestuario" className="shop-secondary-link">Vestuário →</Link>
        </div>}
        {!query && <ShopCarousel ads={ads} platformSlides={platformSlides} />}
        <ShopCategoryCarousel categories={categories} selected={category} failed={categoryError} onSelect={(value) => {
          setParams((current) => {
            const next = new URLSearchParams(current);
            if (value) next.set('category', value);
            else next.delete('category');
            return next;
          });
        }} />
        {cartError && <p className="error-message" role="alert">{cartError}</p>}
        {addedName && <p className="shop-notice" role="status">{addedName} adicionado ao carrinho. <Link to="/cart">Ver carrinho</Link></p>}
        <div className="shop-filters">
          <label className="shop-cashback-filter">
            <input type="checkbox" checked={cashbackOnly} onChange={(event) => {
              const checked = event.target.checked;
              setParams((current) => {
                const next = new URLSearchParams(current);
                if (checked) next.set('cashback', 'true');
                else next.delete('cashback');
                return next;
              });
            }} />
            <span>Só com cashback</span>
          </label>
        </div>
        {loading ? <p className="shop-feedback">Carregando...</p> : (<>
          <section className="search-results" aria-labelledby="marketplace-results-title">
            <h2 id="marketplace-results-title" className={query && !error ? undefined : 'marketplace-screen-reader'}>
              {query && !error ? 'Resultados para “' + query + '” (' + products.length + ')' : 'Produtos'}
            </h2>
            {error ? (
              <div className="empty-state" role="alert"><p>{error}</p>{query && <Link to="/shop">Voltar ao marketplace</Link>}</div>
            ) : products.length === 0 ? (
              <div className="empty-state">
                <p>{cashbackOnly ? 'Nenhum produto com cashback para esta seleção.' : query ? 'Nenhum produto encontrado. Tente outra busca.' : 'Nenhum produto disponível no momento.'}</p>
                {query && <Link to="/shop">Voltar ao marketplace</Link>}
              </div>
            ) : (
              <div className="products-grid card-grid card-grid-7">
                {products.map((product) => {
                  const productUrl = `/store/${product.business_id}?product=${encodeURIComponent(product.id)}`;
                  return (
                    <article key={product.id} className="product-card card-layout">
                      <Link className="product-image card-row-1" to={productUrl} aria-label={`Ver detalhes de ${product.name}`}>
                        {product.images?.length ? <img src={resolveAssetUrl(product.images[0].image_url)} alt="" loading="lazy" /> : <span className="catalog-photo-empty">Sem foto</span>}
                      </Link>
                      <h3 className="card-row-2"><Link to={productUrl}>{product.name}</Link></h3>
                      <p className="product-store card-row-3">{product.business_name || 'Loja'}</p>
                      {product.description && <p className="product-desc card-row-4">{product.description.substring(0, 60)}</p>}
                      <p className="product-price marketplace-cashback-row card-row-5">
                        <span>R$ {Number(product.price).toFixed(2)}</span>
                        <MarketplaceCashbackBadge rate={product.cashback_rate ?? null} />
                      </p>
                      <p className="product-stock card-row-6">{product.stock > 0 ? `${product.stock} em estoque` : 'Fora de estoque'} · <RatingLabel {...product} /></p>
                      <div className="product-actions card-footer card-row-7">
                        <div className="product-purchase-actions">
                          <button onClick={() => handleAddToCart(product)} disabled={product.stock <= 0} className="btn-primary">+ Carrinho</button>
                          <FavoriteButton {...product} />
                        </div>
                        <Link className="shop-secondary-link" to={`/store/${product.business_id}`}>Ver loja</Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          {!query && <section aria-labelledby="marketplace-stores-title">
            <h2 id="marketplace-stores-title" className={cashbackOnly ? undefined : 'marketplace-screen-reader'}>
              {cashbackOnly ? 'Lojas com cashback' : 'Lojas'}
            </h2>
            {storesError ? <div className="empty-state" role="alert"><p>Não foi possível carregar as lojas.</p></div> : businesses.length === 0 ? <div className="empty-state"><p>{cashbackOnly ? 'Nenhuma loja com cashback no momento.' : 'Nenhuma loja disponível no momento.'}</p></div> :
              <div className="businesses-grid card-grid card-grid-6">
                {businesses.map((business) => (
                  <article key={business.id} className="business-card card-layout">
                    <Link to={`/store/${business.id}`} className="business-logo card-row-1" aria-label={`Visitar ${business.name}`}>
                      {business.logo_url ? <img src={resolveAssetUrl(business.logo_url)} alt="" loading="lazy" /> : <span aria-hidden="true">{business.name.trim().slice(0, 2).toUpperCase()}</span>}
                    </Link>
                    <h3 className="card-row-2"><Link to={`/store/${business.id}`}>{business.name}</Link></h3>
                    <p className="business-category marketplace-cashback-row card-row-3">
                      <span>{business.category_label || business.category}</span>
                      {business.has_cashback && <MarketplaceCashbackBadge />}
                    </p>
                    {business.description && <p className="business-desc card-row-4">{business.description.substring(0, 80)}</p>}
                    <div className="business-rating card-row-5"><RatingLabel {...business} /></div>
                    <Link className="shop-secondary-link card-footer card-row-6" to={`/store/${business.id}`}>Visitar loja →</Link>
                  </article>
                ))}
              </div>}
          </section>}
        </>)}
      </div>
    </div>
  );
}
