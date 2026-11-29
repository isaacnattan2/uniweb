import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../context/store';
import { addFavorite, getFavorites, removeFavorite } from '../services/api';
import type { FavoriteProduct } from '../services/api';
import { useFeedback } from './Feedback';
import '../styles/favorites.css';

interface Favorites {
  products: FavoriteProduct[];
  saved: Set<string>;
  pending: Set<string>;
  loading: boolean;
  error: boolean;
  retry: () => void;
  toggle: (productId: string) => Promise<void>;
}

const FavoritesContext = createContext<Favorites | null>(null);

export function useFavorites() {
  return useContext(FavoritesContext);
}

export function CustomerFavoritesProvider({ children }: { children: React.ReactNode }) {
  const { token, userId, userType } = useAuthStore();
  if (!token || !userId || userType !== 'customer') return <>{children}</>;
  return <CustomerFavoritesSession key={userId}>{children}</CustomerFavoritesSession>;
}

function CustomerFavoritesSession({ children }: { children: React.ReactNode }) {
  const [products, setProducts] = useState<FavoriteProduct[]>([]);
  const [pending, setPending] = useState(new Set<string>());
  const inFlight = useRef(new Set<string>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { showToast } = useFeedback();
  const saved = new Set(products.map(({ id }) => id));

  useEffect(() => {
    const request = new AbortController();
    void getFavorites(request.signal).then((rows) => {
      if (!request.signal.aborted) setProducts(rows);
    }).catch(() => {
      if (!request.signal.aborted) setError(true);
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [attempt]);

  function retry() {
    setError(false);
    setLoading(true);
    setAttempt((current) => current + 1);
  }

  async function toggle(productId: string) {
    if (loading || error || inFlight.current.has(productId)) return;
    inFlight.current.add(productId);
    setPending(new Set(inFlight.current));
    try {
      if (saved.has(productId)) {
        await removeFavorite(productId);
        setProducts((rows) => rows.filter(({ id }) => id !== productId));
      } else {
        const product = await addFavorite(productId);
        setProducts((rows) => [product, ...rows.filter(({ id }) => id !== productId)]);
      }
    } catch {
      showToast('Não foi possível atualizar os favoritos. Tente novamente.');
    } finally {
      inFlight.current.delete(productId);
      setPending(new Set(inFlight.current));
    }
  }

  return <FavoritesContext.Provider value={{ products, saved, pending, loading, error, retry, toggle }}>
    {children}
  </FavoritesContext.Provider>;
}

export function FavoriteButton({ id, name }: { id: string; name: string }) {
  const favorites = useFavorites();
  if (!favorites) return null;
  const saved = favorites.saved.has(id);
  return <button type="button" className="favorite-button" aria-label={`Favorito: ${name}`}
    title={saved ? 'Remover dos favoritos' : 'Adicionar aos favoritos'} aria-pressed={saved}
    disabled={favorites.loading || favorites.error || favorites.pending.has(id)} onClick={() => void favorites.toggle(id)}>
    <span aria-hidden="true">{saved ? '♥' : '♡'}</span>
  </button>;
}
