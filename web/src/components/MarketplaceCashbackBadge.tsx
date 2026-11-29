import React from 'react';
import '../styles/marketplace-cashback.css';

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 });

export function MarketplaceCashbackBadge({ rate }: { rate?: number | null }) {
  const label = rate === undefined ? 'Loja com cashback' : `${percent.format((rate ?? 0) / 10000)} de cashback`;
  if (rate === null || rate === 0) return null;
  return <span className="marketplace-cashback-badge">{label}</span>;
}
