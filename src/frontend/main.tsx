import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import RenderBoundary from './components/RenderBoundary';
import CrashNotice from './components/CrashNotice';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RenderBoundary fallback={error => <CrashNotice error={error} />}>
      <App />
    </RenderBoundary>
  </React.StrictMode>
);
