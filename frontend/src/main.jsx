import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './auth/AuthContext.jsx';
import { ToastProvider } from './components/Toast.jsx';
// Tipografías (solo subconjunto latin y los pesos que se usan)
import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/atkinson-hyperlegible/latin-400';
import '@fontsource/atkinson-hyperlegible/latin-700';
import './styles/base.css';
import './styles/layout.css';
import './styles/ui.css';
import './styles/pages.css';

if (!globalThis.crypto?.subtle) {
  // WebCrypto solo existe en contextos seguros (https o localhost). Estilos vía CSSOM: la CSP del
  // gateway (style-src 'self') bloquea atributos style="" en HTML, pero no las asignaciones desde JS.
  const p = document.createElement('p');
  p.textContent = 'Esta aplicación necesita WebCrypto: ábrela por HTTPS o desde localhost.';
  Object.assign(p.style, { padding: '24px', fontFamily: 'system-ui, sans-serif', color: '#1F1418' });
  document.getElementById('root').replaceChildren(p);
} else {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  );
}
