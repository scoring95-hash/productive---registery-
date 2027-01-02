import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initNativeApp } from './native';

void initNativeApp();
createRoot(document.getElementById('root')!).render(<App />);
