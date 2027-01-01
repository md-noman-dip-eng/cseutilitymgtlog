import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const baseUrl = import.meta.env.BASE_URL;
document.documentElement.style.setProperty(
  '--sums-bg-image',
  `url("${baseUrl}assets/aistudio/file_00000000d06491f58fa8db6db83a1d64_d4e1238e.png")`
);

createRoot(document.getElementById('root')!).render(<App />);
