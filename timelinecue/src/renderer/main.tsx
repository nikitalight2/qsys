// Nikita Visual Arts – nikitavisual.art
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// StrictMode is left out on purpose: it would create a second AudioContext in development.
createRoot(document.getElementById('root')!).render(<App />);
