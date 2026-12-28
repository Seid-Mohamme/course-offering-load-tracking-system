import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './site.css';

try { document.documentElement.dataset.theme = localStorage.getItem('theme') ?? ''; } catch { /* private window */ }
createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
