import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveAssetUrl } from '../services/api';
import type { MarketplaceAd } from '../services/api';
import '../styles/shop-carousel.css';

type Slide = { id: string; title: string; content: React.ReactNode };

export function ShopCarousel({ ads, preview = false, initialId, platformSlides = [] }: {
  ads: MarketplaceAd[];
  preview?: boolean;
  initialId?: string;
  platformSlides?: Slide[];
}) {
  const [selectedId, setSelectedId] = useState(initialId);
  const merchantSlides = ads.map((ad) => {
    const image = <img src={resolveAssetUrl(ad.image_url)} alt={ad.title} />;
    return { id: ad.id, title: ad.title, content: preview ? image : <Link to={'/store/' + ad.business_id}>{image}</Link> };
  });
  const slides = [...platformSlides, ...merchantSlides];
  if (!slides.length) return null;
  const index = Math.max(slides.findIndex((slide) => slide.id === selectedId), 0);
  const navigate = (offset: number) => setSelectedId(slides[(index + offset + slides.length) % slides.length].id);

  return (
    <section className={`shop-carousel${platformSlides.length ? ' shop-carousel-marketplace' : ''}`}
      aria-label={preview ? 'Prévia do carrossel' : 'Publicidades do marketplace'}
      aria-roledescription="carrossel" tabIndex={-1} onKeyDown={(event) => {
        if (slides.length < 2) return;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          if (event.target instanceof HTMLElement && event.target.closest('.shop-carousel-slide')) event.currentTarget.focus();
          navigate(event.key === 'ArrowLeft' ? -1 : 1);
        }
      }}>
      <div className="shop-carousel-slide" aria-live="polite">
        {slides[index].content}
      </div>
      {slides.length > 1 && (
        <>
          <button type="button" className="shop-carousel-arrow shop-carousel-prev" aria-label="Publicidade anterior" onClick={() => navigate(-1)} />
          <button type="button" className="shop-carousel-arrow shop-carousel-next" aria-label="Próxima publicidade" onClick={() => navigate(1)} />
          <div className="shop-carousel-dots" aria-label="Posições do carrossel">
            {slides.map((item, itemIndex) => (
              <button key={item.id} type="button" aria-current={index === itemIndex ? 'true' : undefined}
                aria-label={'Publicidade ' + (itemIndex + 1) + ': ' + item.title}
                onClick={() => setSelectedId(item.id)} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
