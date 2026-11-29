import React from 'react';
import { Link } from 'react-router-dom';
import { useFavorites } from '../components/CustomerFavorites';
import { resolveAssetUrl } from '../services/api';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function FavoritesPage() {
  const favorites = useFavorites();
  return <main className="favorites-page">
    <div className="container">
      <h1>Meus favoritos</h1>
      {(!favorites || favorites.loading) ? <p role="status">Carregando favoritos…</p> :
        favorites.error ? <div>
          <p role="alert">Não foi possível carregar seus favoritos.</p>
          <button type="button" className="btn-secondary" onClick={favorites.retry}>Tentar novamente</button>
        </div> : !favorites.products.length ? <div className="favorites-empty">
          <p>Você ainda não salvou produtos. Use o coração na vitrine para guardar o que quiser comprar depois.</p>
          <Link to="/shop">Explorar o marketplace</Link>
        </div> : <ul className="favorites-list">
          {favorites.products.map((product) => {
            const productUrl = `/store/${product.business_id}?product=${encodeURIComponent(product.id)}`;
            return <li className="favorite-product" key={product.id}>
              <Link className="favorite-photo" to={productUrl} aria-label={`Ver ${product.name}`}>
                {product.image_url ? <img src={resolveAssetUrl(product.image_url)} loading="lazy" alt="" /> : <span>Sem foto</span>}
              </Link>
              <div className="favorite-product-details">
                <h2><Link to={productUrl}>{product.name}</Link></h2>
                <p>{product.business_name}</p>
                <strong>{currency.format(Number(product.price))}</strong>
                {product.stock <= 0 && <p>Fora de estoque</p>}
              </div>
              <button type="button" className="btn-secondary" aria-label={`Remover ${product.name} dos favoritos`}
                disabled={favorites.pending.has(product.id)} onClick={() => void favorites.toggle(product.id)}>Remover</button>
            </li>;
          })}
        </ul>}
    </div>
  </main>;
}
