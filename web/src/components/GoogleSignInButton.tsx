import { useEffect, useRef } from 'react';

type GoogleCredentialResponse = { credential: string };

declare global {
  interface Window {
    google?: { accounts: { id: {
      initialize: (configuration: { client_id: string; callback: (response: GoogleCredentialResponse) => void }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
    } } };
  }
}

const scriptId = 'google-identity-services';

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts.id) return Promise.resolve();
  const loaded = document.getElementById(scriptId) as HTMLScriptElement | null;
  if (loaded) return new Promise((resolve, reject) => {
    loaded.addEventListener('load', () => resolve(), { once: true });
    loaded.addEventListener('error', () => reject(new Error('Não foi possível carregar o Google.')), { once: true });
  });
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = scriptId;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Não foi possível carregar o Google.'));
    document.head.appendChild(script);
  });
}

export function GoogleSignInButton({ onCredential, onError }: {
  onCredential: (credential: string) => void;
  onError: (message: string) => void;
}) {
  const target = useRef<HTMLDivElement>(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  useEffect(() => {
    onCredentialRef.current = onCredential;
    onErrorRef.current = onError;
  }, [onCredential, onError]);

  useEffect(() => {
    if (!clientId || !target.current) return;
    let active = true;
    loadGoogleScript().then(() => {
      if (!active || !target.current || !window.google) return;
      window.google.accounts.id.initialize({ client_id: clientId, callback: ({ credential }) => onCredentialRef.current(credential) });
      window.google.accounts.id.renderButton(target.current, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'rectangular', width: 320 });
    }).catch((error: Error) => { if (active) onErrorRef.current(error.message); });
    return () => { active = false; };
  }, [clientId]);

  if (!clientId) return null;
  return <div className="google-sign-in" ref={target} aria-label="Entrar com Google" />;
}
