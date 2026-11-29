import React, { useEffect, useRef, useState } from 'react';
import type { MarketplaceCategory } from '../services/api';
import '../styles/shop-category-carousel.css';

const photoCells: Record<string, number> = {
  roupas: 0, eletronicos: 1, informatica: 2, 'casa-e-decoracao': 3, 'beleza-e-cuidados-pessoais': 4,
  brinquedos: 5, livros: 6, papelaria: 7, autopecas: 8, 'ferramentas-e-construcao': 9,
  farmacia: 10, 'pet-shop': 11, lanchonete: 12, alimentos: 13,
};

export function ShopCategoryCarousel({ categories, selected, failed, onSelect }: {
  categories: MarketplaceCategory[];
  selected: string;
  failed: boolean;
  onSelect: (value: string) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ previous: false, next: false });
  const options = [{ value: '', label: 'Todas' }, ...categories];
  if (selected && !categories.some(({ value }) => value === selected)) {
    options.push({ value: selected, label: selected });
  }

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const updateEdges = () => setEdges({
      previous: element.scrollLeft > 2,
      next: element.scrollLeft + element.clientWidth < element.scrollWidth - 2,
    });
    const resize = new ResizeObserver(updateEdges);
    resize.observe(element);
    updateEdges();
    element.addEventListener('scroll', updateEdges, { passive: true });
    return () => {
      resize.disconnect();
      element.removeEventListener('scroll', updateEdges);
    };
  }, [categories, selected]);

  useEffect(() => {
    const element = track.current;
    const active = element?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!element || !active) return;
    const trackBounds = element.getBoundingClientRect();
    const activeBounds = active.getBoundingClientRect();
    if (activeBounds.left < trackBounds.left || activeBounds.right > trackBounds.right) {
      element.scrollBy({ left: activeBounds.left - trackBounds.left });
    }
  }, [categories, selected]);

  function move(direction: number) {
    const element = track.current;
    if (!element) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollBy({ left: direction * Math.max(element.clientWidth * 0.85, 100), behavior: reducedMotion ? 'auto' : 'smooth' });
  }

  return <section className="shop-categories" aria-labelledby="shop-categories-title">
    <h2 id="shop-categories-title" className="marketplace-screen-reader">Categorias</h2>
    {failed && <p role="status">Categorias indisponíveis no momento.</p>}
    <div className="shop-category-rail">
      <button type="button" className="shop-category-arrow" aria-label="Categorias anteriores"
        disabled={!edges.previous} onClick={() => move(-1)}>‹</button>
      <div className="shop-category-track" ref={track}>
        {options.map(({ value, label }) => {
          const cell = Object.prototype.hasOwnProperty.call(photoCells, value) ? photoCells[value] : 14;
          return <button type="button" key={value} className="shop-category-tile" aria-pressed={value === selected}
            onClick={() => onSelect(value)}>
            <span className="shop-category-photo" aria-hidden="true"
              style={{ backgroundPosition: `${(cell % 5) * 25}% ${Math.floor(cell / 5) * 50}%` }} />
            <span>{label}</span>
          </button>;
        })}
      </div>
      <button type="button" className="shop-category-arrow" aria-label="Próximas categorias"
        disabled={!edges.next} onClick={() => move(1)}>›</button>
    </div>
  </section>;
}
