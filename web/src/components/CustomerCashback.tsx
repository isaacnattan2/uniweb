import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuthStore } from '../context/store';
import { acknowledgeCashback, getCustomerCashback } from '../services/api';
import { useFeedback } from './Feedback';

const CashbackContext = createContext<number | undefined>(undefined);
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const cashbackChanged = 'customer-cashback-changed';

export function refreshCustomerCashback() {
  window.dispatchEvent(new Event(cashbackChanged));
}

export function useCustomerCashback() {
  return useContext(CashbackContext);
}

export function CustomerCashbackProvider({ children }: { children: React.ReactNode }) {
  const { token, userId, userType } = useAuthStore();
  const { pathname, search } = useLocation();
  const { showToast } = useFeedback();
  const customerId = token && userType === 'customer' ? userId : null;
  const [wallet, setWallet] = useState<{ userId: string; balance: number }>();

  useEffect(() => {
    if (!customerId || pathname === '/login' || pathname.startsWith('/register')) return;
    const session = new AbortController();
    let latest: AbortController | undefined;
    const shown = new Set<string>();
    async function load() {
      latest?.abort();
      const request = new AbortController();
      latest = request;
      try {
        const { balanceCents, credits } = await getCustomerCashback(request.signal);
        if (request.signal.aborted || session.signal.aborted) return;
        setWallet({ userId: customerId!, balance: Number(balanceCents) });
        const recent = credits.filter(({ id }) => !shown.has(id));
        if (recent.length) {
          recent.forEach(({ id }) => shown.add(id));
          const amount = recent.reduce((sum, { cents }) => sum + Number(cents), 0);
          showToast(`Você recebeu ${currency.format(amount / 100)} de cashback.`);
        }
        if (credits.length) void acknowledgeCashback(credits.map(({ id }) => id), session.signal).catch(() => {});
      } catch {
        if (!request.signal.aborted && !session.signal.aborted) setWallet(undefined);
      }
    }
    void load();
    window.addEventListener('focus', load);
    window.addEventListener(cashbackChanged, load);
    const paymentReturned = new URLSearchParams(search).get('checkout') === 'success';
    const timers = paymentReturned ? [2000, 5000, 10000].map((delay) => window.setTimeout(load, delay)) : [];
    return () => {
      latest?.abort();
      session.abort();
      window.removeEventListener('focus', load);
      window.removeEventListener(cashbackChanged, load);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [customerId, token, pathname, search, showToast]);

  return <CashbackContext.Provider value={wallet?.userId === customerId ? wallet.balance : undefined}>
    {children}
  </CashbackContext.Provider>;
}
